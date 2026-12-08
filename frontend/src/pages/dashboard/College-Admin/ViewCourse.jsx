import { useContext, useEffect, useState } from "react";
import { useLocation, useParams, useNavigate, Navigate } from "react-router-dom";
import { AuthContext } from "../../../auth/AuthContext";
import api from "../../../api/axios";
import Loading from "../../../components/Loading";
import Breadcrumb from "../../../components/Breadcrumb";
import PageHeader from "../../../components/PageHeader";
import ApiError from "../../../components/ApiError";
import { logger } from "../../../utils/logger";
import { Badge } from "react-bootstrap";
import useRole from "../../../hooks/useRole";

import {
  FaBookOpen,
  FaLayerGroup,
  FaAward,
  FaClock,
  FaTag,
  FaBuilding,
  FaCalendarAlt,
  FaCheckCircle,
  FaTimesCircle,
  FaArrowLeft,
  FaEdit,
  FaChalkboardTeacher,
  FaUserGraduate,
  FaInfoCircle,
  FaCopy
} from "react-icons/fa";

export default function ViewCourse() {
  const { id } = useParams();
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const location = useLocation();
  const { canEdit } = useRole();
  const requestedReturnTo = location.state?.returnTo;
  const returnToCourses =
    typeof requestedReturnTo === "string" &&
    /^\/courses(?:\?.*)?$/.test(requestedReturnTo)
      ? requestedReturnTo
      : `/courses${location.search}`;

  const [course, setCourse] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [copiedField, setCopiedField] = useState(null);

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

  /* ================= SECURITY ================= */
  if (!user) return <Navigate to="/login" />;
  if (user.role !== "COLLEGE_ADMIN" && user.role !== "PRINCIPAL")
    return <Navigate to="/dashboard" replace />;

  /* ================= FETCH COURSE ================= */
  useEffect(() => {
    const fetchCourse = async () => {
      try {
        const res = await api.get(`/courses/${id}`);
        setCourse(res.data?.course || res.data);
      } catch (err) {
        const statusCode = err.response?.status;
        const errorCode = err.response?.data?.code;
        const backendMessage = err.response?.data?.message;
        const errorMessage = backendMessage || "Failed to load course details. Please try again.";

        logger.error("Error fetching course:", statusCode, errorCode);

        setError({
          message: errorMessage,
          statusCode,
          errorCode,
        });
      } finally {
        setLoading(false);
      }
    };

    fetchCourse();
  }, [id]);

  /* ================= LOADING STATE ================= */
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
          text="Loading Course Details..."
        />
      </div>
    </div>
  );
}

  /* ================= ERROR/NOT FOUND STATE ================= */
  if (error) {
    return (
      <ApiError
        title="Course Loading Error"
        message={error.message}
        statusCode={error.statusCode}
        errorCode={error.errorCode}
        onRetry={() => window.location.reload()}
        onGoBack={() => navigate(returnToCourses)}
      />
    );
  }

  if (!course) {
    return (
      <ApiError
        title="Course Loading Error"
        message="Course not found"
        statusCode={404}
        onGoBack={() => navigate(returnToCourses)}
      />
    );
  }

  const handleCopyToClipboard = (text, field) => {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const getStatusVariant = (status) => {
    const statusLower = status?.toLowerCase();
    if (statusLower === 'active') return 'success';
    if (statusLower === 'inactive') return 'secondary';
    if (statusLower === 'pending') return 'warning';
    if (statusLower === 'archived') return 'danger';
    return 'secondary';
  };

  const getTypeVariant = (type) => {
    const typeLower = type?.toLowerCase();
    if (typeLower === 'theory') return 'info';
    if (typeLower === 'practical') return 'warning';
    if (typeLower === 'both') return 'primary';
    return 'secondary';
  };

  const getLevelVariant = (level) => {
    const levelLower = level?.toLowerCase();
    if (levelLower?.includes('undergraduate') || levelLower?.includes('bachelor')) return 'primary';
    if (levelLower?.includes('postgraduate') || levelLower?.includes('master')) return 'purple';
    if (levelLower?.includes('doctorate') || levelLower?.includes('phd')) return 'danger';
    if (levelLower?.includes('diploma')) return 'info';
    return 'secondary';
  };

  return (
    <div className="view-course-page" style={{ paddingTop: "0.5rem" }}>
      {/* ================= BREADCRUMB ================= */}
    <div
      style={{
        width: "100%",
        margin: "0 auto",
        paddingTop: 0,
      }}
    >
      <div style={{ width: "100%" }}>
        <Breadcrumb
          items={[
            { label: "Dashboard", path: "/dashboard/college-admin" },
            { label: "Courses", path: returnToCourses },
            { label: course.name },
          ]}
        />
      </div>
    </div>
      
      {/* PAGE HEADER */}
      <PageHeader
        icon={FaBookOpen}
        title={course.name}
        subtitle={
          <div
            style={{
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "0.5rem",
              marginTop: "0.35rem",
            
            }}
          >
            <span
              className="course-code"
              onClick={() => handleCopyToClipboard(course.code, "code")}
              title="Click to copy course code"
              role="button"
              tabIndex={0}
              onKeyDown={(e) =>
                e.key === "Enter" &&
                handleCopyToClipboard(course.code, "code")
              }
            >
              <FaTag className="course-code__icon" />
              {course.code}

              {copiedField === "code" && (
                <span className="copy-tooltip">Copied!</span>
              )}
            </span>

            <span
              className={`status-badge status-badge--${course.status?.toLowerCase()}`}
            >
              <FaCheckCircle />
              {course.status || "Active"}
            </span>
          </div>
        }
        actions={
          <>
            {/* Back Button */}
            <button
              type="button"
              onClick={() => navigate(returnToCourses)}
              aria-label="Back to courses"
              title="Back to courses"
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
              <FaArrowLeft size={15} />
              <span>Back</span>
            </button>

            {/* Edit Course Button */}
            {canEdit("courses") && (
              <button
                type="button"
                onClick={() =>
                  navigate(`/courses/edit/${course._id}${location.search}`, {
                    state: { returnTo: returnToCourses },
                  })
                }
                style={{
                    minHeight: "48px",
                    padding: "0 20px",
                    border: "1px solid rgba(255, 255, 255, 0.35)",
                    borderRadius: "12px",
                    background: "white",
                    color: "#0E3746",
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
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = "translateY(0)";
                  e.currentTarget.style.boxShadow = "none";
                }}
              >
                <FaEdit size={15} />
                <span>Edit Course</span>
              </button>
            )}
          </>
        }
      />

      {/* MAIN CONTENT */}
      <main className="page-content">
        {/* OVERVIEW CARD */}
        <section className="card card--overview">
          <div className="card__header">
            <div className="card__header-left">
              <FaInfoCircle className="card__header-icon" />
              <h2 className="card__title">Course Overview</h2>
            </div>
          </div>
          <div className="card__body">
            <div className="overview-grid">
              <OverviewItem
                icon={<FaLayerGroup />}
                label="Program Level"
                value={course.programLevel || "Not specified"}
                variant={getLevelVariant(course.programLevel)}
              />
              <OverviewItem
                icon={<FaBuilding />}
                label="Department"
                value={course.department_id?.name || "Not assigned"}
                isLink={!!course.department_id}
                onClick={() => course.department_id && navigate(`/departments/view/${course.department_id._id}`)}
              />
              <OverviewItem
                icon={<FaChalkboardTeacher />}
                label="Course Type"
                value={course.type || "Not specified"}
                badge
                variant={getTypeVariant(course.type)}
              />
              <OverviewItem
                icon={<FaUserGraduate />}
                label="Max Students"
                value={course.maxStudents ? `${course.maxStudents} students` : "No limit"}
              />
            </div>
          </div>
        </section>

        {/* COURSE DETAILS GRID */}
        <section className="card card--details">
          <div className="card__header">
            <div className="card__header-left">
              <FaAward className="card__header-icon" />
              <h2 className="card__title">Course Details</h2>
            </div>
          </div>
          <div className="card__body">
            <div className="details-grid">
              <DetailItem
                icon={<FaTag />}
                label="Course Code"
                value={course.code}
                onCopy={() => handleCopyToClipboard(course.code, 'detail-code')}
                showCopy
              />
              <DetailItem
                icon={<FaLayerGroup />}
                label="Program Level"
                value={course.programLevel || "Not specified"}
              />
              <DetailItem
                icon={<FaBuilding />}
                label="Department"
                value={course.department_id?.name || "Not assigned"}
              />
              <DetailItem
                icon={<FaChalkboardTeacher />}
                label="Course Type"
                value={
                  <Badge 
                    bg={getTypeVariant(course.type)} 
                    className="detail-badge"
                  >
                    {course.type || "N/A"}
                  </Badge>
                }
              />
              <DetailItem
                icon={<FaUserGraduate />}
                label="Maximum Students"
                value={course.maxStudents || "No limit"}
              />
              <DetailItem
                icon={<FaAward />}
                label="Credits"
                value={course.credits || "Not specified"}
              />
              <DetailItem
                icon={<FaClock />}
                label="Duration (Semesters)"
                value={`${course.durationSemesters || 'N/A'} semesters`}
              />
              <DetailItem
                icon={<FaCalendarAlt />}
                label="Duration (Years)"
                value={`${course.durationYears || 'N/A'} years`}
              />
              <DetailItem
                icon={<FaCheckCircle />}
                label="Status"
                value={
                  <Badge 
                    bg={getStatusVariant(course.status)} 
                    className="detail-badge"
                  >
                    {course.status || "N/A"}
                  </Badge>
                }
              />
              <DetailItem
                icon={<FaCalendarAlt />}
                label="Created At"
                value={course.createdAt ? new Date(course.createdAt).toLocaleDateString('en-US', { 
                  year: 'numeric', 
                  month: 'short', 
                  day: 'numeric' 
                }) : "Not available"}
              />
              <DetailItem
                icon={<FaCalendarAlt />}
                label="Last Updated"
                value={course.updatedAt ? new Date(course.updatedAt).toLocaleDateString('en-US', { 
                  year: 'numeric', 
                  month: 'short', 
                  day: 'numeric' 
                }) : "Not available"}
              />
            </div>
          </div>
        </section>
      </main>

      <style>{`
        /* =====================================================
           VIEW COURSE PAGE - Enterprise SaaS Design
           Matching Sidebar Color Scheme
           ===================================================== */

        :root {
          /* Brand Colors - Matching Sidebar */
          --brand-primary: #1a4b6d;
          --brand-primary-dark: #0f3a4a;
          --brand-primary-light: #2a6b8d;
          --brand-accent: #4fc3f7;
          --brand-success: #28a745;
          --brand-warning: #ffc107;
          --brand-danger: #dc3545;
          --brand-info: #17a2b8;
          --brand-purple: #6f42c1;
          --brand-secondary: #6c757d;

          /* Background Colors */
          --bg-page: #f5f7fa;
          --bg-card: #ffffff;
          --bg-hover: #f8f9fa;

          /* Text Colors */
          --text-primary: #1e293b;
          --text-secondary: #64748b;
          --text-muted: #94a3b8;
          --text-inverse: #ffffff;

          /* Border Colors */
          --border-light: #e2e8f0;
          --border-medium: #cbd5e1;

          /* Shadows */
          --shadow-sm: 0 1px 3px rgba(0, 0, 0, 0.05);
          --shadow-md: 0 4px 12px rgba(0, 0, 0, 0.08);
          --shadow-lg: 0 8px 24px rgba(0, 0, 0, 0.12);
          --shadow-xl: 0 12px 40px rgba(0, 0, 0, 0.15);

          /* Border Radius */
          --radius-sm: 0.375rem;
          --radius-md: 0.5rem;
          --radius-lg: 0.75rem;
          --radius-xl: 1rem;
          --radius-2xl: 1.25rem;

          /* Spacing */
          --spacing-xs: 0.25rem;
          --spacing-sm: 0.5rem;
          --spacing-md: 0.75rem;
          --spacing-lg: 1rem;
          --spacing-xl: 1.25rem;
          --spacing-2xl: 1.5rem;
          --spacing-3xl: 2rem;

          /* Transitions */
          --transition-fast: 150ms ease;
          --transition-base: 250ms ease;
          --transition-slow: 350ms cubic-bezier(0.4, 0, 0.2, 1);
        }

        /* ================= PAGE WRAPPER ================= */
        .view-course-page {
          min-height: 100vh;
          background: var(--bg-page);
          padding: 0;
          padding: 20px 20px;
        }

        /* ================= PAGE HEADER ================= */
.page-header {
  margin: 0 2rem 1.25rem;
  padding: 1.25rem 1.5rem;
  background: #0E3746;
  border-radius: 15px;
  box-shadow: 0 8px 24px rgba(15, 69, 83, 0.18);
}

.page-header__content {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1.5rem;
}

        /* ================= LEFT SECTION - Back Button + Icon + Title + Badges ================= */
.page-header__left {
  display: flex;
  align-items: center;
  gap: 1rem;
  flex: 1;
  min-width: 0;
}

        /* ================= RIGHT SECTION - Edit Button ================= */
.page-header__right {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.6rem;
  flex-shrink: 0;
}



        /* Course Icon Wrapper */

.page-header__icon-wrapper {
  width: 52px;
  height: 52px;
  

  display: flex;
  align-items: center;
  justify-content: center;

  background: rgba(255, 255, 255, 0.12);
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 50%;

  color: #ffffff;
  font-size: 1.45rem;
}

.page-header__icon-wrapper:hover {
  background: rgba(255, 255, 255, 0.12);
  transform: none;
}

.page-header__icon {
  color: #ffffff;
}


        /* Course Info Section */
.page-header__info {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
}

.page-header__title {
    margin: 0;
  font-size: 1.4rem;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.2;
  color: #ffffff;

}

        /* Badges Row */
        
.page-header__badges {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-top: 0.35rem;
}
        .course-code {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 4px 10px;
          background: rgba(255, 255, 255, 0.15);
          border-radius: 8px;
          font-size: 0.8125rem;
          font-weight: 500;
          color: var(--text-inverse);
          cursor: pointer;
          transition: all var(--transition-fast);
          position: relative;
          border: 1px solid rgba(255, 255, 255, 0.2);
        }

        .course-code:hover {
          background: rgba(255, 255, 255, 0.25);
          border-color: rgba(255, 255, 255, 0.35);
        }

        .course-code__icon {
          font-size: 0.6875rem;
          opacity: 0.85;
        }

        .copy-tooltip {
          position: absolute;
          top: calc(100% + 8px);
          left: 50%;
          transform: translateX(-50%);
          background: var(--brand-success);
          color: white;
          padding: var(--spacing-xs) var(--spacing-sm);
          border-radius: var(--radius-sm);
          font-size: 0.75rem;
          font-weight: 600;
          white-space: nowrap;
          box-shadow: var(--shadow-md);
          animation: tooltip-fade-in 0.2s ease;
        }

        @keyframes tooltip-fade-in {
          from {
            opacity: 0;
            transform: translateX(-50%) translateY(-4px);
          }
          to {
            opacity: 1;
            transform: translateX(-50%) translateY(0);
          }
        }

        .status-badge {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 4px 10px;
          border-radius: 8px;
          font-size: 0.75rem;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.5px;
          transition: all var(--transition-fast);
        }

        .status-badge--active {
          background: rgba(34, 197, 94, 0.2);
          color: #22c55e;
          border: 1px solid rgba(34, 197, 94, 0.35);
        }

        .status-badge--inactive {
          background: rgba(107, 114, 128, 0.2);
          color: #9ca3af;
          border: 1px solid rgba(107, 114, 128, 0.35);
        }

        .status-badge--pending {
          background: rgba(255, 193, 7, 0.2);
          color: #fbbf24;
          border: 1px solid rgba(255, 193, 7, 0.35);
        }

        .status-badge--archived {
          background: rgba(220, 53, 69, 0.2);
          color: #f87171;
          border: 1px solid rgba(220, 53, 69, 0.35);
        }

        /* ================= ACTIONS ================= */
        .page-header__actions {
          display: flex;
          align-items: center;
          flex-shrink: 0;
        }

        /* ================= BUTTONS ================= */
.btn {
  height: 42px;
  padding: 0 1.1rem;

  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;

  border-radius: 10px;

  font-size: 0.85rem;
  font-weight: 600;

  white-space: nowrap;
  cursor: pointer;

  transition:
    transform 0.2s ease,
    box-shadow 0.2s ease,
    background 0.2s ease,
    color 0.2s ease;
}
.btn--secondary {
  background: rgba(255, 255, 255, 0.12);
  color: #ffffff;
  border: 1px solid rgba(255, 255, 255, 0.22);
  box-shadow: none;
}

.btn--secondary:hover {
  background: rgba(255, 255, 255, 0.18);
  color: #ffffff;
  border-color: rgba(255, 255, 255, 0.28);
  transform: translateY(-2px);
  box-shadow: 0 4px 10px rgba(0, 0, 0, 0.15);
}

.btn--secondary:active {
  transform: translateY(0);
  box-shadow: none;
}
.btn--primary {
  background: #ffffff;
  border: 1px solid #ffffff;
  color: #0E3746;
}

.btn--primary:hover {
  background: #ffffff;
  border-color: #ffffff;
  color: #0E3746;

  transform: translateY(-2px);
  box-shadow: 0 4px 10px rgba(0, 0, 0, 0.15);
}

        .btn--primary:active {
          transform: translateY(0);
          box-shadow: 0 2px 8px rgba(40, 167, 69, 0.3);
        }

        .btn--outline {
          background: transparent;
          color: var(--text-inverse);
          border: 1px solid rgba(255, 255, 255, 0.3);
        }

        .btn--outline:hover {
          background: rgba(255, 255, 255, 0.1);
          border-color: rgba(255, 255, 255, 0.5);
        }

        /* ================= PAGE CONTENT ================= */
.page-content {
           width: 100%;
           max-width: 100%;
           margin: 0;
           padding: 0 0 var(--spacing-3xl);
           display: flex;
           flex-direction: column;
           gap: var(--spacing-2xl);
           box-sizing: border-box;
         }

        /* ================= CARD COMPONENT ================= */
        .card {
          background: var(--bg-card);
          border-radius: var(--radius-xl);
          box-shadow: var(--shadow-md);
          overflow: hidden;
          border: 1px solid var(--border-light);
          transition: all var(--transition-base);
        }

        .card:hover {
          box-shadow: var(--shadow-lg);
        }

        .card__header {
          padding: var(--spacing-lg) var(--spacing-xl);
          background: linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%);
          border-bottom: 1px solid var(--border-light);
          display: flex;
          justify-content: space-between;
          align-items: center;
        }

        .card__header-left {
          display: flex;
          align-items: center;
          gap: var(--spacing-md);
        }

        .card__header-icon {
          font-size: 1.25rem;
          color: var(--brand-primary);
        }

        .card__title {
          margin: 0;
          font-size: 1.125rem;
          font-weight: 700;
          color: var(--text-primary);
        }

        .card__body {
          padding: var(--spacing-xl);
        }

        /* ================= OVERVIEW GRID ================= */
        .overview-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
          gap: var(--spacing-lg);
        }

        .overview-item {
          display: flex;
          align-items: flex-start;
          gap: var(--spacing-md);
          padding: var(--spacing-lg);
          background: var(--bg-hover);
          border-radius: var(--radius-lg);
          border: 1px solid var(--border-light);
          transition: all var(--transition-fast);
          cursor: default;
        }

        .overview-item--clickable {
          cursor: pointer;
        }

        .overview-item--clickable:hover {
          background: #f1f5f9;
          border-color: var(--brand-accent);
          transform: translateY(-2px);
          box-shadow: var(--shadow-md);
        }

        .overview-item__icon {
          width: 48px;
          height: 48px;
          background: linear-gradient(135deg, var(--brand-primary) 0%, var(--brand-primary-light) 100%);
          border-radius: var(--radius-md);
          display: flex;
          align-items: center;
          justify-content: center;
          color: white;
          font-size: 1.25rem;
          flex-shrink: 0;
        }

        .overview-item__content {
          flex: 1;
          min-width: 0;
        }

        .overview-item__label {
          font-size: 0.75rem;
          font-weight: 600;
          color: var(--text-secondary);
          text-transform: uppercase;
          letter-spacing: 0.5px;
          margin-bottom: var(--spacing-xs);
        }

        .overview-item__value {
          font-size: 1rem;
          font-weight: 600;
          color: var(--text-primary);
          line-height: 1.4;
        }

        /* ================= DETAILS GRID ================= */
        .details-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
          gap: var(--spacing-lg);
        }

        .detail-item {
          display: flex;
          flex-direction: column;
          gap: var(--spacing-xs);
          padding: var(--spacing-lg);
          background: var(--bg-hover);
          border-radius: var(--radius-lg);
          border: 1px solid var(--border-light);
          transition: all var(--transition-fast);
          position: relative;
        }

        .detail-item:hover {
          border-color: var(--brand-accent);
          background: #f8fafc;
        }

        .detail-item__header {
          display: flex;
          align-items: center;
          gap: var(--spacing-sm);
        }

        .detail-item__icon {
          font-size: 1rem;
          color: var(--brand-primary);
          flex-shrink: 0;
        }

        .detail-item__label {
          font-size: 0.75rem;
          font-weight: 600;
          color: var(--text-secondary);
          text-transform: uppercase;
          letter-spacing: 0.5px;
        }

        .detail-item__value {
          font-size: 0.9375rem;
          font-weight: 600;
          color: var(--text-primary);
          line-height: 1.5;
          word-break: break-word;
        }

        .detail-item__copy-btn {
          position: absolute;
          top: var(--spacing-md);
          right: var(--spacing-md);
          width: 32px;
          height: 32px;
          border-radius: var(--radius-sm);
          background: transparent;
          border: 1px solid var(--border-light);
          color: var(--text-secondary);
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: all var(--transition-fast);
          opacity: 0;
        }

        .detail-item:hover .detail-item__copy-btn {
          opacity: 1;
        }

        .detail-item__copy-btn:hover {
          background: var(--brand-primary);
          border-color: var(--brand-primary);
          color: white;
        }

        .detail-badge {
          font-size: 0.8125rem;
          padding: 0.375rem 0.75rem;
          border-radius: 20px;
          font-weight: 600;
          text-transform: uppercase;
          letter-spacing: 0.5px;
        }

        /* ================= ERROR STATE ================= */
        .error-state {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          min-height: 60vh;
          text-align: center;
          padding: var(--spacing-3xl);
        }

        .error-state__icon {
          width: 80px;
          height: 80px;
          background: rgba(220, 53, 69, 0.1);
          border-radius: 50%;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 2.5rem;
          color: var(--brand-danger);
          margin-bottom: var(--spacing-xl);
        }

        .error-state__title {
          margin: 0 0 var(--spacing-md) 0;
          font-size: 1.5rem;
          font-weight: 700;
          color: var(--text-primary);
        }

        .error-state__message {
          margin: 0 0 var(--spacing-xl) 0;
          font-size: 1rem;
          color: var(--text-secondary);
          max-width: 400px;
        }

/* =========================================================
   VIEW COURSE - MOBILE & TABLET RESPONSIVENESS
   Desktop layout remains unchanged
   ========================================================= */


/* =========================================================
   TABLET
   ========================================================= */

@media (min-width: 769px) and (max-width: 1024px) {

  .view-course-page {
    width: 100%;
    overflow-x: hidden;
  }

  /* Fix the 1460px fixed-width problem */
  .page-header__content {
    width: 100%;
    max-width: 100%;
    margin: 0;
  }

  .page-header {
    margin-left: 1rem;
    margin-right: 1rem;
    padding: 18px 20px;
  }

  .page-content {
    width: 100%;
    max-width: 100%;
    padding: 0 0 2rem;
  }

  /* Overview */
  .overview-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.85rem;
  }

  .overview-item {
    padding: 1rem;
  }

  .overview-item__icon {
    width: 44px;
    height: 44px;
    font-size: 1.1rem;
  }

  .overview-item__value {
    font-size: 0.95rem;
    word-break: break-word;
  }

  /* Details */
  .details-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.85rem;
  }

  .detail-item {
    padding: 1rem;
  }
}


/* =========================================================
   MOBILE
   ========================================================= */

@media (max-width: 768px) {

  /* Prevent horizontal page overflow */
  .view-course-page {
    width: 100%;
    max-width: 100%;
    overflow-x: hidden;
  }


  /* =====================================================
     HEADER
     ===================================================== */

  .page-header {
    width: calc(100% - 1.5rem);
    margin: 0.75rem auto 1rem;
    padding: 1rem;
    border-radius: 14px;
    box-sizing: border-box;
  }

  /*
     IMPORTANT:
     Remove the desktop 1460px width.
  */
  .page-header__content {
    width: 100%;
    max-width: 100%;
    margin: 0;

    display: flex;
    flex-direction: column;
    align-items: stretch;

    gap: 1rem;
  }


  /* Header left section */
  .page-header__left {
    width: 100%;
    min-width: 0;

    display: flex;
    flex-direction: row;
    align-items: flex-start;

    gap: 0.65rem;
  }


  /* Back button */
  .btn--icon {
    width: 42px;
    height: 42px;
    min-width: 42px;
    flex-shrink: 0;
  }


  /* Course icon */
  .page-header__icon-wrapper {
    width: 42px;
    height: 42px;
    min-width: 42px;

    border-radius: 10px;
    font-size: 1.1rem;
  }


  /* Course information */
  .page-header__info {
    min-width: 0;
    width: 100%;

    gap: 0.5rem;
  }


  /* Course title */
  .page-header__title {
    font-size: 1.2rem;
    line-height: 1.3;

    overflow-wrap: anywhere;
    word-break: break-word;
  }


  /* Badges */
  .page-header__badges {
    width: 100%;

    display: flex;
    flex-wrap: wrap;
    align-items: center;

    gap: 0.4rem;
  }

  .course-code {
    max-width: 100%;
    font-size: 0.75rem;

    overflow-wrap: anywhere;
  }

  .status-badge {
    font-size: 0.7rem;
  }


  /* Edit button */
  .page-header__right {
    width: 100%;
    margin-top: 0;

    display: flex;
    justify-content: stretch;
  }

  .page-header__right .btn {
    width: 100%;
  }


  /* =====================================================
     MAIN CONTENT
     ===================================================== */

  .page-content {
    width: 100%;
    max-width: 100%;

    margin: 0;
    padding: 0 0 1.5rem;

    gap: 1rem;
    box-sizing: border-box;
  }


  /* =====================================================
     CARDS
     ===================================================== */

  .card {
    width: 100%;
    border-radius: 14px;
    box-sizing: border-box;
  }


  .card__header {
    padding: 0.9rem 1rem;
  }


  .card__header-left {
    gap: 0.6rem;
  }


  .card__header-icon {
    font-size: 1.1rem;
    flex-shrink: 0;
  }


  .card__title {
    font-size: 1.05rem;
    line-height: 1.3;
  }


  .card__body {
    padding: 1rem;
  }


  /* =====================================================
     COURSE OVERVIEW
     ===================================================== */

  .overview-grid {
    display: grid;
    grid-template-columns: 1fr;

    gap: 0.75rem;
  }


  .overview-item {
    width: 100%;
    min-width: 0;

    padding: 0.85rem;

    gap: 0.75rem;
    border-radius: 12px;

    box-sizing: border-box;
  }


  .overview-item__icon {
    width: 44px;
    height: 44px;
    min-width: 44px;

    border-radius: 10px;
    font-size: 1.05rem;
  }


  .overview-item__content {
    min-width: 0;
    width: 100%;
  }


  .overview-item__label {
    font-size: 0.7rem;
    margin-bottom: 0.2rem;
  }


  .overview-item__value {
    font-size: 0.92rem;
    line-height: 1.4;

    overflow-wrap: anywhere;
    word-break: break-word;
  }


  /* =====================================================
     COURSE DETAILS
     ===================================================== */

  .details-grid {
    display: grid;
    grid-template-columns: 1fr;

    gap: 0.75rem;
  }


  .detail-item {
    width: 100%;
    min-width: 0;

    padding: 0.85rem;
    border-radius: 12px;

    box-sizing: border-box;
  }


  .detail-item__label {
    font-size: 0.7rem;
  }


  .detail-item__value {
    font-size: 0.9rem;
    line-height: 1.4;

    overflow-wrap: anywhere;
    word-break: break-word;
  }


  /* Always make copy button accessible on touch */
  .detail-item__copy-btn {
    opacity: 1;
    width: 30px;
    height: 30px;

    top: 0.65rem;
    right: 0.65rem;
  }


  /* Badge */
  .detail-badge {
    font-size: 0.72rem;
    padding: 0.3rem 0.65rem;
  }
}


/* =========================================================
   SMALL MOBILE
   ========================================================= */

@media (max-width: 480px) {

  .page-header {
    width: calc(100% - 1rem);
    margin: 0.5rem auto 0.85rem;

    padding: 0.85rem;
    border-radius: 12px;
  }


  .page-header__left {
    gap: 0.55rem;
  }


  .btn--icon {
    width: 38px;
    height: 38px;
    min-width: 38px;
  }


  .page-header__icon-wrapper {
    width: 38px;
    height: 38px;
    min-width: 38px;

    font-size: 1rem;
  }


  .page-header__title {
    font-size: 1.05rem;
  }


  .course-code,
  .status-badge {
    font-size: 0.68rem;
  }


  .page-content {
    padding: 0 0 1.25rem;
    gap: 0.85rem;
  }


  .card {
    border-radius: 12px;
  }


  .card__header {
    padding: 0.8rem 0.9rem;
  }


  .card__title {
    font-size: 1rem;
  }


  .card__body {
    padding: 0.85rem;
  }


  .overview-item,
  .detail-item {
    padding: 0.75rem;
  }


  .overview-item__icon {
    width: 40px;
    height: 40px;
    min-width: 40px;
  }


  .overview-item__value {
    font-size: 0.88rem;
  }


  .detail-item__value {
    font-size: 0.86rem;
  }
}


/* =========================================================
   VERY SMALL PHONES
   ========================================================= */

@media (max-width: 360px) {

  .page-header {
    padding: 0.75rem;
  }

  .page-header__title {
    font-size: 0.98rem;
  }

  .page-content {
    padding-left: 0;
    padding-right: 0;
  }

  .card__body {
    padding: 0.75rem;
  }

  .overview-item,
  .detail-item {
    padding: 0.7rem;
  }
}
  /* =========================================================
   MOBILE HEADER - BACK BUTTON FIX
   ========================================================= */

@media (max-width: 768px) {

  .page-header__left {
    display: flex;
    flex-direction: row !important;
    align-items: flex-start !important;
    gap: 0.65rem;
    width: 100%;
  }

  /* Circular back button */
  .page-header__left .btn--icon {
    width: 44px;
    height: 44px;
    min-width: 44px;
    padding: 0;

    flex: 0 0 44px;

    display: flex;
    align-items: center;
    justify-content: center;

    border-radius: 50% !important;

    background: rgba(255, 255, 255, 0.16);
    border: 1px solid rgba(255, 255, 255, 0.25);

    color: #ffffff;

    visibility: visible !important;
    opacity: 1 !important;
  }

  .page-header__left .btn--icon svg {
    width: 18px;
    height: 18px;
    display: block;
  }

  .page-header__icon-wrapper {
    width: 44px;
    height: 44px;
    min-width: 44px;
    flex: 0 0 44px;
  }

  .page-header__info {
    flex: 1;
    min-width: 0;
  }
}


/* =========================================================
   SMALL MOBILE
   ========================================================= */

@media (max-width: 480px) {

  .page-header__left {
    flex-direction: row !important;
    align-items: flex-start !important;
    gap: 0.55rem;
  }

  .page-header__left .btn--icon {
    width: 40px;
    height: 40px;
    min-width: 40px;
    flex-basis: 40px;

    border-radius: 50% !important;
  }

  .page-header__left .btn--icon svg {
    width: 17px;
    height: 17px;
  }

  .page-header__icon-wrapper {
    width: 40px;
    height: 40px;
    min-width: 40px;
    flex-basis: 40px;

    border-radius: 10px;
  }

  .page-header__title {
    font-size: 1.05rem;
    line-height: 1.25;
  }

  /*
     Keep badges underneath the title,
     not underneath the back button.
  */
  .page-header__info {
    min-width: 0;
    flex: 1;
  }

  .page-header__badges {
    margin-top: 0.25rem;
  }
}
      `}</style>
    </div>
  );
}

/* ================= OVERVIEW ITEM COMPONENT ================= */
const OverviewItem = ({ icon, label, value, variant = 'primary', isLink = false, onClick, badge = false }) => {
  const handleClick = () => {
    if (isLink && onClick) {
      onClick();
    }
  };

  return (
    <div 
      className={`overview-item ${isLink ? 'overview-item--clickable' : ''}`}
      onClick={handleClick}
      role={isLink ? 'button' : undefined}
      tabIndex={isLink ? 0 : undefined}
      onKeyDown={isLink ? (e) => e.key === 'Enter' && onClick() : undefined}
    >
      <div className="overview-item__icon">
        {icon}
      </div>
      <div className="overview-item__content">
        <div className="overview-item__label">{label}</div>
        <div className="overview-item__value">
          {badge ? (
            <span className={`badge badge-${variant}`}>{value}</span>
          ) : (
            value
          )}
        </div>
      </div>
    </div>
  );
};

/* ================= DETAIL ITEM COMPONENT ================= */
const DetailItem = ({ icon, label, value, showCopy = false, onCopy }) => (
  <div className="detail-item">
    <div className="detail-item__header">
      <span className="detail-item__icon">{icon}</span>
      <span className="detail-item__label">{label}</span>
    </div>
    <div className="detail-item__value">{value}</div>
    {showCopy && typeof value === 'string' && (
      <button
        className="detail-item__copy-btn"
        onClick={onCopy}
        aria-label={`Copy ${label}`}
        title="Copy to clipboard"
      >
        <FaCopy />
      </button>
    )}
  </div>
);
