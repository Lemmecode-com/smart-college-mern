import {
  useCallback,
  useContext,
  useEffect,
  useState,
  useMemo,
} from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { AuthContext } from "../../../auth/AuthContext";
import api from "../../../api/axios";
import Loading from "../../../components/Loading";
import Breadcrumb from "../../../components/Breadcrumb";
import PageHeader from "../../../components/PageHeader";
import Pagination from "../../../components/Pagination";
import StandardListView from "../../../components/StandardListView/StandardListView";
import useRole from "../../../hooks/useRole";
import ApiError from "../../../components/ApiError";
import { toast } from "react-toastify";
import { logger } from "../../../utils/logger";

import {
  FaMoneyBillWave,
  FaEye,
  FaEdit,
  FaTrash,
  FaPlus,
  FaSearch,
  FaFilter,
  FaSyncAlt,
  FaExclamationTriangle,
  FaCheckCircle,
  FaArrowLeft,
  FaUniversity,
  FaLayerGroup,
  FaUsers,
  FaRupeeSign,
  FaListOl,
  FaCalendarAlt,
  FaInfoCircle,
  FaSpinner,
  FaDownload,
  FaChevronDown,
  FaChevronUp,
  FaBolt,
  FaStar,
  FaAward,
  FaTimes,
} from "react-icons/fa";

const FEE_CATEGORIES = ["GEN", "OBC", "SC", "ST", "EWS"];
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
const FEE_STRUCTURE_ROLES = ["COLLEGE_ADMIN", "ACCOUNTANT", "PRINCIPAL"];

export default function FeeStructureList() {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const { canCreate, canEdit, canDelete } = useRole();
  const canAccessFeeStructures = FEE_STRUCTURE_ROLES.includes(user?.role);

  const [structures, setStructures] = useState([]);
  const [structureToDelete, setStructureToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("");
  const [courseFilter, setCourseFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  
  const [stats, setStats] = useState({
    totalStructures: 0,
    totalFeeAmount: 0,
    categories: {},
    courses: {}
  });
  
  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage] = useState(10);

  /* ================= FETCH ================= */
  const calculateStats = useCallback((structureList) => {
    const categories = {};
    const courses = {};
    let totalFeeAmount = 0;

    structureList.forEach((structure) => {
      categories[structure.category] = (categories[structure.category] || 0) + 1;

      const courseName = structure.course_id?.name || "Unknown";
      courses[courseName] = (courses[courseName] || 0) + 1;

      totalFeeAmount += structure.totalFee || 0;
    });

    setStats({
      totalStructures: structureList.length,
      totalFeeAmount,
      categories,
      courses,
    });
  }, []);

  const loadStructures = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get("/fees/structure");
      const data = res.data || [];
      setStructures(data);

      calculateStats(data);
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      const backendMessage = err.response?.data?.message;
      const errorMessage = backendMessage || "Failed to load fee structures.";

      logger.error("Error fetching fee structures:", statusCode, errorCode);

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
      setLoading(false);
    }
  }, [calculateStats]);

  useEffect(() => {
    if (!canAccessFeeStructures) return;
    loadStructures();
  }, [canAccessFeeStructures, loadStructures]);

  /* ================= RETRY HANDLER ================= */
  const handleRetry = () => {
    loadStructures();
  };



  /* ================= FILTERING & PAGINATION ================= */
  const departments = useMemo(() => {
    const departmentMap = new Map();

    structures.forEach((structure) => {
      const department = structure.course_id?.department_id;
      if (department?._id && department.name) {
        departmentMap.set(String(department._id), {
          id: String(department._id),
          name: department.name,
        });
      }
    });

    return Array.from(departmentMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
  }, [structures]);

  const courses = useMemo(() => {
    const courseMap = new Map();

    structures.forEach((structure) => {
      const course = structure.course_id;
      if (course?._id && course.name) {
        const courseDepartmentId = course.department_id?._id
          ? String(course.department_id._id)
          : "";

        if (!departmentFilter || courseDepartmentId === departmentFilter) {
          courseMap.set(String(course._id), {
            id: String(course._id),
            name: course.name,
          });
        }
      }
    });

    return Array.from(courseMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
  }, [structures, departmentFilter]);

  useEffect(() => {
    if (departments.length === 1 && !departmentFilter) {
      setDepartmentFilter(departments[0].id);
    }
  }, [departments]);

  useEffect(() => {
    if (courses.length === 1 && !courseFilter) {
      setCourseFilter(courses[0].id);
    }
  }, [courses]);

  const filteredStructures = useMemo(() => {
    const normalizedSearch = searchTerm.trim().toLowerCase();

    return structures.filter((structure) => {
      const course = structure.course_id;
      const department = course?.department_id;
      const matchesSearch =
        !normalizedSearch ||
        course?.name?.toLowerCase().includes(normalizedSearch) ||
        department?.name?.toLowerCase().includes(normalizedSearch) ||
        structure.category?.toLowerCase().includes(normalizedSearch) ||
        structure.totalFee?.toString().includes(normalizedSearch);
      const matchesDepartment =
        !departmentFilter ||
        String(department?._id || "") === departmentFilter;
      const matchesCourse =
        !courseFilter || String(course?._id || "") === courseFilter;
      const matchesCategory =
        !categoryFilter || structure.category === categoryFilter;

      return (
        matchesSearch &&
        matchesDepartment &&
        matchesCourse &&
        matchesCategory
      );
    });
  }, [
    structures,
    searchTerm,
    departmentFilter,
    courseFilter,
    categoryFilter,
  ]);
  
  // Pagination calculations
  const totalPages = Math.ceil(filteredStructures.length / itemsPerPage);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = startIndex + itemsPerPage;
  const currentStructures = filteredStructures.slice(startIndex, endIndex);
    



  // Reset pagination whenever the search or filters change.
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, departmentFilter, courseFilter, categoryFilter]);

  const handleDepartmentChange = (nextDepartmentId) => {
    setDepartmentFilter(nextDepartmentId);

    if (courseFilter) {
      const selectedCourse = structures.find(
        (structure) => String(structure.course_id?._id || "") === courseFilter,
      )?.course_id;
      const selectedCourseDepartmentId = String(
        selectedCourse?.department_id?._id || "",
      );

      if (
        !selectedCourse ||
        (nextDepartmentId && selectedCourseDepartmentId !== nextDepartmentId)
      ) {
        setCourseFilter("");
      }
    }
  };

  const resetFilters = () => {
    setSearchTerm("");
    setDepartmentFilter("");
    setCourseFilter("");
    setCategoryFilter("");
    setCurrentPage(1);
  };

  const hasActiveFilters = Boolean(
    searchTerm || departmentFilter || courseFilter || categoryFilter,
  );

  /* ================= SECURITY ================= */
  if (!user) return <Navigate to="/login" />;
  if (!canAccessFeeStructures) return <Navigate to="/dashboard" replace />;

  /* ================= DELETE ================= */
 /* ================= DELETE MODAL ================= */

// Open the custom confirmation modal
const handleDelete = (structure) => {
  setStructureToDelete(structure);
};

// Delete only after the user confirms in the custom modal
const confirmDelete = async () => {
  if (!structureToDelete || deleting) return;

  const id = structureToDelete._id;
  setDeleting(true);

  try {
    await api.delete(`/fees/structure/${id}`);

    const updatedStructures = structures.filter(
      (structure) => structure._id !== id
    );

    setStructures(updatedStructures);
    calculateStats(updatedStructures);

    toast.success("Fee structure deleted successfully");
    setStructureToDelete(null);
  } catch (err) {
    const backendMessage =
      err.response?.data?.message ||
      "Failed to delete fee structure. Please try again.";

    toast.error(backendMessage);
  } finally {
    setDeleting(false);
  }
};


  /* ================= STANDARD LIST COLUMNS ================= */

const columns = [
  {
    key: "department",
    label: "Department",
    sortable: true,
    width: "160px",
    render: (structure) => (
      <div className="department-name">
        {structure.course_id?.department_id?.name || "N/A"}
      </div>
    ),
  },
  {
    key: "course",
    label: "Course",
    sortable: true,
    width: "280px",
    render: (structure) => (
      <div className="course-info">
        <div className="fee-structure-course-name">
          {structure.course_id?.name || "N/A"}
        </div>
      </div>
    ),
  },

  {
    key: "category",
    label: "Category",
    sortable: true,
    width: "160px",
    render: (structure) => (
      <span
        className={`category-badge category-${
          structure.category?.toLowerCase() || "general"
        }`}
      >
        {structure.category || "N/A"}
      </span>
    ),
  },

  {
    key: "totalFee",
    label: "Total Fee",
    sortable: true,
    width: "150px",
    render: (structure) => (
      <div className="fee-amount">
        <FaRupeeSign className="rupee-icon" />
        {structure.totalFee?.toLocaleString() || "0"}
      </div>
    ),
  },

  {
    key: "installments",
    label: "Installments",
    sortable: true,
    width: "150px",
    render: (structure) => (
      <div className="installment-info">
        <FaListOl className="installment-icon" />
        {structure.installments?.length || 0}
        <span className="installment-label">
          installments
        </span>
      </div>
    ),
  },
];

/* ================= STANDARD LIST ACTIONS ================= */

const tableActions = {
  label: "Actions",
  width: "220px",
  items: [
    {
      key: "view",
      label: "View",
      icon: FaEye,
      className: "view-btn",
      onClick: (structure) =>
        navigate(`/fees/view/${structure._id}`),
    },

    {
      key: "edit",
      label: "Edit",
      icon: FaEdit,
      className: "edit-btn",
      show: () => canEdit("fee-structure"),
      onClick: (structure) =>
        navigate(`/fees/edit/${structure._id}`),
    },

    {
      key: "delete",
      label: "Delete",
      icon: FaTrash,
      className: "delete-btn",
      show: () => canDelete("fee-structure"),
      onClick: (structure) => handleDelete(structure),
    },
  ],
};
  /* ================= LOADING SKELETON ================= */
  const renderSkeleton = () => (
    <div className="skeleton-container">
      <div className="skeleton-stats-grid">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="skeleton-stat-card">
            <div className="skeleton-stat-icon"></div>
            <div className="skeleton-stat-content">
              <div className="skeleton-stat-label"></div>
              <div className="skeleton-stat-value"></div>
            </div>
          </div>
        ))}
      </div>
      
      <div className="skeleton-table">
        <div className="skeleton-table-header">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="skeleton-header-cell"></div>
          ))}
        </div>
        {[...Array(5)].map((_, i) => (
          <div key={i} className="skeleton-table-row">
            <div className="skeleton-cell skeleton-text short"></div>
            <div className="skeleton-cell skeleton-text long"></div>
            <div className="skeleton-cell skeleton-text medium"></div>
            <div className="skeleton-cell skeleton-text medium"></div>
            <div className="skeleton-cell skeleton-text short"></div>
            <div className="skeleton-cell skeleton-actions">
              <div className="skeleton-action"></div>
              <div className="skeleton-action"></div>
              <div className="skeleton-action"></div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );

  /* ================= ERROR STATE ================= */
  if (error && !loading) {
    return (
      <ApiError
        title="Fee Structures Loading Error"
        message={error.message}
        statusCode={error.statusCode}
        errorCode={error.errorCode}
        onRetry={handleRetry}
        onGoBack={() => navigate(-1)}
      />
    );
  }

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
            text="Loading fee structures..."
          />
        </div>
      </div>
    );
  }
  return (
    <div className="fee-structures-list erp-page erp-viewport-min-100 fee-structure-page" style={{ background: "#f5f7fa" }}>
      {/* BREADCRUMBS */}
      <div className="course-breadcrumb-wrapper">
      <Breadcrumb
        items={[
          { label: "Dashboard", path: "/dashboard" },
          { label: "Fee Management",},
          { label: "Fee Structures" }
        ]}
      />
      </div>

     
      {/* HEADER */}
      <PageHeader
        icon={FaMoneyBillWave}
        title="Fee Structures Management"
        subtitle="Manage course-wise & category-based fee structures with flexible installments"
        actions={
          canCreate("fee-structure") && (
            <button
              className="erp-btn erp-btn-primary"
              onClick={() => navigate("/fees/create")}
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
                  e.currentTarget.style.transform = "translateY(-1px)";
                  e.currentTarget.style.boxShadow =
                    "0 4px 10px rgba(20, 27, 41, 0.18)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.transform = "translateY(0)";
                  e.currentTarget.style.boxShadow = "none";
                }}
            >
              <FaPlus className="erp-btn-icon pulse" />
              <span>Create New Structure</span>
            </button>
          )
        }
      />

      {/* STATS CARDS */}
      <div className="stats-grid animate-fade-in fee-structure-stats-grid">
        <div className="stat-card fee-structure-stat-card">
          <div className="stat-card-icon" style={{background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)'}}>
            <FaListOl />
          </div>
          <div className="stat-card-content">
            <div className="stat-card-label">Total Structures</div>
            <div className="stat-card-value">{stats.totalStructures}</div>
          </div>
        </div>
        <div className="stat-card fee-structure-stat-card">
          <div className="stat-card-icon" style={{background: 'linear-gradient(135deg, #f093fb 0%, #f5576c 100%)'}}>
            <FaRupeeSign />
          </div>
          <div className="stat-card-content">
            <div className="stat-card-label">Total Fee Amount</div>
            <div className="stat-card-value">₹{stats.totalFeeAmount.toLocaleString()}</div>
          </div>
        </div>
        <div className="stat-card fee-structure-stat-card">
          <div className="stat-card-icon" style={{background: 'linear-gradient(135deg, #4facfe 0%, #00f2fe 100%)'}}>
            <FaUsers />
          </div>
          <div className="stat-card-content">
            <div className="stat-card-label">Categories</div>
            <div className="stat-card-value">{Object.keys(stats.categories).length}</div>
          </div>
        </div>
        <div className="stat-card fee-structure-stat-card">
          <div className="stat-card-icon" style={{background: 'linear-gradient(135deg, #43e97b 0%, #38f9d7 100%)'}}>
            <FaLayerGroup />
          </div>
          <div className="stat-card-content">
            <div className="stat-card-label">Courses Covered</div>
            <div className="stat-card-value">{Object.keys(stats.courses).length}</div>
          </div>
        </div>
      </div>

      {/* CONTROLS SECTION */}
      <div className="erp-card animate-fade-in">
        <div className="erp-card-body">
          <div className="fee-filter-header">
            <div className="fee-filter-header-icon"><FaFilter /></div>
            <div className="fee-filter-header-copy">
              <h3>Filter Fee Structures</h3>
              <p>Search and narrow fee structures by department, course, or category</p>
            </div>
          </div>
          <div className="controls-container fee-filter-grid">
            <div className="search-box fee-filter-search">
              <FaSearch className="search-icon" />
              <input
                type="text"
                placeholder="Search by course, department, or fee amount..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                aria-label="Search fee structures"
              />
              {searchTerm && (
                <button
                  type="button"
                  className="fee-search-clear"
                  onClick={() => setSearchTerm("")}
                  aria-label="Clear search"
                >
                  ×
                </button>
              )}
            </div>

            <div className="fee-filter-field">
              <label htmlFor="fee-department-filter">Department</label>
              <select
                id="fee-department-filter"
                className="fee-filter-select"
                value={departmentFilter}
                onChange={(e) => handleDepartmentChange(e.target.value)}
              >
                <option value="">All Departments</option>
                {departments.map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="fee-filter-field">
              <label htmlFor="fee-course-filter">Course</label>
              <select
                id="fee-course-filter"
                className="fee-filter-select"
                value={courseFilter}
                onChange={(e) => setCourseFilter(e.target.value)}
              >
                <option value="">All Courses</option>
                {courses.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="fee-filter-field fee-category-filter">
              <label htmlFor="fee-category-filter">Category</label>
              <select
                id="fee-category-filter"
                className="fee-filter-select"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
              >
                <option value="">All Categories</option>
                {FEE_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
            </div>

<div className="fee-filter-meta">
              <span className="fee-filter-count">
                Showing {filteredStructures.length} of {structures.length} fee structures
              </span>
              <div className="fee-active-filters">
                {departmentFilter && (
                  <button type="button" className="fee-active-chip" onClick={() => { setDepartmentFilter(""); setCourseFilter(""); }}>
                    {departments.find(d => d.id === departmentFilter)?.name || "Department"} ×
                  </button>
                )}
                {courseFilter && (
                  <button type="button" className="fee-active-chip" onClick={() => setCourseFilter("")}>
                    {courses.find(c => c.id === courseFilter)?.name || "Course"} ×
                  </button>
                )}
                {categoryFilter && (
                  <button type="button" className="fee-active-chip" onClick={() => setCategoryFilter("")}>
                    {categoryFilter} ×
                  </button>
                )}
              </div>
            </div>

            <div className="actions-group fee-filter-actions">
              <button
                type="button"
                className="fee-reset-btn"
                onClick={resetFilters}
              >
                Reset Filters
              </button>
              <button
                type="button"
                className="refresh-btn"
                onClick={loadStructures}
                title="Refresh data"
                aria-label="Refresh fee structures"
              >
                <FaSyncAlt className="refresh-icon spin " /> 
                <span>Refresh</span>
              </button>
            </div>
          </div>
        </div>
      </div>

 {/* FEE STRUCTURES LIST */}

<StandardListView
  className="fee-structures-list"
  title="Fee Structures List"
  icon={FaMoneyBillWave}
  count={filteredStructures.length}
  columns={columns}
  data={currentStructures}
  loading={false}
  emptyState={{
    icon: FaMoneyBillWave,

    title: "No Fee Structures Found",

    description: hasActiveFilters
      ? "No fee structures match your search criteria. Try adjusting your search."
      : "There are no fee structures configured yet. Create your first structure to get started.",

    action:
      !hasActiveFilters && canCreate("fee-structure")
        ? {
            label: "Create First Fee Structure",
            icon: FaPlus,
            onClick: () => navigate("/fees/create"),
          }
        : undefined,
  }}
  actions={tableActions}
/>

{totalPages > 1 && (
  <div style={{ marginBottom: "24px" }}>
    <Pagination
      page={currentPage}
      totalPages={totalPages}
      setPage={setCurrentPage}
    />
  </div>
)}



{/* DELETE FEE STRUCTURE MODAL */}
{structureToDelete && (
  <div
    className="fee-delete-overlay"
    onClick={() => {
      if (!deleting) setStructureToDelete(null);
    }}
  >
    <div
      className="fee-delete-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fee-delete-title"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="fee-delete-header">
        <div className="fee-delete-icon">
          <FaExclamationTriangle />
        </div>

        <button
          type="button"
          className="fee-delete-close"
          onClick={() => setStructureToDelete(null)}
          disabled={deleting}
          aria-label="Close delete confirmation"
        >
          <FaTimes />
        </button>
      </div>

      <div className="fee-delete-body">
        <h3 id="fee-delete-title">Delete Fee Structure</h3>

        <p className="fee-delete-description">
          Are you sure you want to delete this fee structure?
          This action cannot be undone.
        </p>

        <div className="fee-delete-details">
          <div className="fee-delete-detail-row">
            <span>Course:</span>
            <strong>
              {structureToDelete.course_id?.name || "N/A"}
            </strong>
          </div>

          <div className="fee-delete-detail-row">
            <span>Category:</span>
            <strong>{structureToDelete.category || "N/A"}</strong>
          </div>

          <div className="fee-delete-detail-row">
            <span>Total Fee:</span>
            <strong>
              ₹{(structureToDelete.totalFee || 0).toLocaleString("en-IN")}
            </strong>
          </div>

          <div className="fee-delete-detail-row">
            <span>Installments:</span>
            <strong>
              {structureToDelete.installments?.length || 0}
            </strong>
          </div>
        </div>

        <div className="fee-delete-warning">
          <FaExclamationTriangle />
          <span>
            Please verify the fee structure details before permanently
            deleting this record.
          </span>
        </div>
      </div>

      <div className="fee-delete-footer">
        <button
          type="button"
          className="fee-delete-cancel"
          onClick={() => setStructureToDelete(null)}
          disabled={deleting}
        >
          Cancel
        </button>

        <button
          type="button"
          className="fee-delete-confirm"
          onClick={confirmDelete}
          disabled={deleting}
        >
          {deleting ? (
            <>
              <FaSyncAlt className="fee-delete-spinner" />
              Deleting...
            </>
          ) : (
            <>
              <FaTrash />
              Delete Permanently
            </>
          )}
        </button>
      </div>
    </div>
  </div>
)}


      {/* STYLES */}
      <style>{`
 

        /* BREADCRUMBS */
        .course-breadcrumb-wrapper {
          width: 100%;
          margin-top: 20px;
          padding-top: 25px;
        }
        

        
     
        
         /* STATS GRID */
          .stats-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
            gap: 1rem;
            margin-bottom: 1.5rem;
          }
         
         .stat-card {
           background: white;
           padding: 1rem;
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
         
         .stat-card-icon {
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
         
         .stat-card-content {
           flex: 1;
           min-width: 0;
         }
         
         .stat-card-label {
           font-size: 0.75rem;
           color: #666;
           font-weight: 600;
           margin-bottom: 0.25rem;
           line-height: 1.2;
         }
         
         .stat-card-value {
           font-size: 1.25rem;
           font-weight: 700;
           color: #1a4b6d;
           line-height: 1.2;
           white-space: nowrap;
           overflow: hidden;
           text-overflow: ellipsis;
         }
        
        /* CONTROLS CARD */
        .erp-card {
          background: white;
          border-radius: 16px;
          box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08);
          margin-bottom: 1.5rem;
          overflow: hidden;
          transition: all 0.3s ease;
        }
        
        .erp-card:hover {
          box-shadow: 0 6px 24px rgba(0, 0, 0, 0.12);
        }
        
        .erp-card-header {
          padding: 1.5rem 1.75rem;
          background: linear-gradient(135deg, #f8f9fa 0%, #e9ecef 100%);
          border-bottom: 1px solid #e9ecef;
          display: flex;
          justify-content: space-between;
          align-items: center;
        }
        
        .erp-card-header h3 {
          margin: 0;
          font-size: 1.35rem;
          font-weight: 700;
          color: #1a4b6d;
          display: flex;
          align-items: center;
          gap: 0.75rem;
        }
        
        .erp-card-icon {
          color: #1a4b6d;
          font-size: 1.25rem;
        }
        
        .structure-count {
          background: rgba(26, 75, 109, 0.1);
          color: #1a4b6d;
          padding: 0.25rem 0.75rem;
          border-radius: 20px;
          font-size: 0.875rem;
          font-weight: 600;
        }


        
        .erp-card-body {
          padding: 0;
        }
        
        .fee-structure-page .controls-container {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 1.25rem 1.75rem;
          flex-wrap: wrap;
          gap: 1rem;
        }
        
        .search-box {
          position: relative;
          flex: 1;
          min-width: 0;
          max-width: 600px;
        }
        
        .search-icon {
          position: absolute;
          left: 1rem;
          top: 50%;
          transform: translateY(-50%);
          color: #666;
          font-size: 1rem;
        }
        
        .search-box input {
          width: 100%;
          padding: 0.75rem 1rem 0.75rem 2.5rem;
          border: 2px solid #e9ecef;
          border-radius: 10px;
          font-size: 0.95rem;
          transition: all 0.3s ease;
        }
        
        .search-box input:focus {
          border-color: #1a4b6d;
          box-shadow: 0 0 0 0.2rem rgba(26, 75, 109, 0.15);
        }
        
        .actions-group {
          display: flex;
          gap: 0.75rem;
          flex-shrink: 0;
        }
        
        .export-btn {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          padding: 0.75rem 1.25rem;
          background: linear-gradient(135deg, #43a047 0%, #2e7d32 100%);
          color: white;
          border: none;
          border-radius: 10px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.3s ease;
          box-shadow: 0 4px 12px rgba(67, 160, 71, 0.3);
        }
        
        .export-btn:hover {
          transform: translateY(-2px);
          box-shadow: 0 6px 16px rgba(67, 160, 71, 0.4);
        }
        
        .export-icon {
          font-size: 1.1rem;
        }
        
.refresh-btn {
  width: 104px;
  height: 40px;
  padding: 0;
  border-radius: 10px;
  background: #1a4b6d;
  border: 2px solid #1a4b6d;
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.3s ease;
  box-shadow: 0 4px 10px rgba(26, 75, 109, 0.2);
  gap: 0.5rem;
}

.refresh-btn:hover {
  background: #123b56;
  border-color: #123b56;
  color: #ffffff;
  // transform: rotate(90deg);
}

.refresh-icon {
  width: 14px;
  height: 14px;
  font-size: 10px;
  color: #ffffff;
  fill: currentColor;
  display: block;
}
        

        
        /* TABLE */
        .table-container {
          overflow-x: auto;
          border-radius: 0 0 16px 16px;
        }
        
        .erp-table {
          width: 100%;
          border-collapse: collapse;
          min-width: 800px;
        }
        
.erp-table thead {
           background: linear-gradient(135deg, #1a4b6d 0%, #0f3a4a 100%);
           color: white;
         }
         
         .erp-table th {
           padding: 0.5rem 0.75rem;
           text-align: left;
           font-weight: 600;
           font-size: 0.8125rem;
           cursor: pointer;
           user-select: none;
           position: relative;
         }
         
         .erp-table th:hover {
           background: rgba(255, 255, 255, 0.1);
         }
         
         .erp-table th::after {
           content: "";
           position: absolute;
           right: 0.75rem;
           top: 50%;
           transform: translateY(-50%);
           width: 0;
           height: 0;
           border-left: 5px solid transparent;
           border-right: 5px solid transparent;
         }
         
         .erp-table tbody tr {
           border-bottom: 1px solid #eef1f5;
           transition: all 0.2s ease;
         }
         
         .erp-table tbody tr:nth-child(even) {
           background: #f8fafc;
         }
         
         .erp-table tbody tr:hover {
           background: #f0f5f9;
         }
         
         .erp-table td {
           padding: 0.4rem 0.75rem;
           color: #2c3e50;
           font-weight: 500;
           vertical-align: middle;
           font-size: 0.875rem;
         }
         
         .course-info {
           display: flex;
           flex-direction: column;
           gap: 0.1rem;
         }
 
         .fee-structure-course-name {
           font-weight: 600;
           color: #1a4b6d;
           font-size: 0.875rem;
           white-space: normal;
           overflow-wrap: anywhere;
           word-break: break-word;
           line-height: 1.3;
         }

        .course-meta {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          flex-wrap: wrap;
        }

        .course-code {
          font-size: 0.75rem;
          color: #6c757d;
          background: #f0f2f5;
          padding: 0.1rem 0.4rem;
          border-radius: 4px;
        }

        .category-badge {
          display: inline-block;
          padding: 0.25rem 0.75rem;
          border-radius: 20px;
          font-size: 0.8rem;
          font-weight: 600;
          background: rgba(33, 150, 243, 0.1);
          color: #1976d2;
        }
        
        .category-gen { background: rgba(76, 175, 80, 0.1); color: #4CAF50; }
        .category-obc { background: rgba(255, 152, 0, 0.1); color: #e68a00; }
        .category-sc { background: rgba(156, 39, 176, 0.1); color: #9c27b0; }
        .category-st { background: rgba(244, 67, 54, 0.1); color: #f44336; }
        .category-ews { background: rgba(33, 150, 243, 0.1); color: #2196f3; }
        
        .fee-amount {
          display: flex;
          align-items: center;
          gap: 0.01rem;
          font-weight: 700;
          color: #1a4b6d;
          font-size: 1rem;
        }

        .rupee-icon {
          color: #2e7d32;
          font-size: 1rem;
          // animation: float 3s ease-in-out infinite;
        }

        .installment-info {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          color: #1a4b6d;
        }

        .installment-icon {
          color: #6c757d;
          font-size: 0.9rem;
        }

        .installment-label {
          font-size: 0.8rem;
          color: #6c757d;
        }
        
        .action-cell {
          text-align: center;
          min-width: 180px;
        }
        
        .action-buttons {
          display: flex;
          flex-direction: row;
          justify-content: center;
          align-items: center;
          gap: 0.75rem;
        }
        
.action-btn {
            width: 32px;
            height: 32px;
            border-radius: 8px;
            display: flex;
            align-items: center;
            justify-content: center;
            border: none;
            cursor: pointer;
            transition: all 0.2s ease;
            color: white;
            font-size: 0.9rem;
            position: relative;
            overflow: hidden;
          }
        
        .action-btn::before {
          content: "";
          position: absolute;
          top: 50%;
          left: 50%;
          width: 0;
          height: 0;
          border-radius: 50%;
          background: rgba(255, 255, 255, 0.3);
          transform: translate(-50%, -50%);
          transition: width 0.3s, height 0.3s;
        }
        
        .action-btn:hover::before {
          width: 200%;
          height: 200%;
        }
        
        .view-btn {
          background: linear-gradient(135deg, #2196F3 0%, #1976D2 100%);
        }
        
        .edit-btn {
          background: linear-gradient(135deg, #FF9800 0%, #F57C00 100%);
        }
        
        .delete-btn {
          background: linear-gradient(135deg, #F44336 0%, #D32F2F 100%);
        }
        
        .action-btn:hover {
          transform: translateY(-2px) scale(1.1);
          box-shadow: 0 4px 8px rgba(0,0,0,0.25);
        }
        
        .action-icon {
          position: relative;
          z-index: 1;
        }
        
        /* EMPTY STATE */
        .empty-state {
          text-align: center;
          padding: 3rem 2rem;
          color: #666;
        }
        
        .empty-icon {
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
          animation: pulse 2s ease-in-out infinite;
        }
        
        .empty-state h3 {
          font-size: 1.75rem;
          color: #2c3e50;
          margin-bottom: 0.75rem;
        }
        
        .empty-description {
          font-size: 1.1rem;
          margin-bottom: 1.5rem;
          max-width: 600px;
          margin-left: auto;
          margin-right: auto;
          color: #6c757d;
        }
        
        .empty-action {
          background: linear-gradient(135deg, #1a4b6d 0%, #0f3a4a 100%);
          border: none;
          padding: 0.875rem 2rem;
          font-size: 1.05rem;
          font-weight: 600;
          border-radius: 10px;
          box-shadow: 0 4px 15px rgba(26, 75, 109, 0.4);
        }
        
        .empty-action:hover {
          transform: translateY(-2px);
          box-shadow: 0 6px 20px rgba(26, 75, 109, 0.5);
        }
        
        /* SKELETON LOADING */
        .skeleton-container {
          padding: 1.5rem;
        }
        
        .skeleton-stats-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
          gap: 1.5rem;
          margin-bottom: 1.5rem;
        }
        
        .skeleton-stat-card {
          background: #f8f9fa;
          padding: 1.5rem;
          border-radius: 16px;
          display: flex;
          align-items: center;
          gap: 1.25rem;
        }
        
        .skeleton-stat-icon {
          width: 52px;
          height: 52px;
          border-radius: 14px;
          background: #e9ecef;
        }
        
        .skeleton-stat-content {
          flex: 1;
        }
        
        .skeleton-stat-label {
          height: 16px;
          background: #e9ecef;
          border-radius: 4px;
          width: 60%;
          margin-bottom: 0.5rem;
        }
        
        .skeleton-stat-value {
          height: 28px;
          background: #e9ecef;
          border-radius: 4px;
          width: 40%;
        }
        
        .skeleton-table {
          border-radius: 12px;
          overflow: hidden;
          box-shadow: 0 2px 8px rgba(0,0,0,0.05);
        }
        
        .skeleton-table-header {
          display: grid;
          grid-template-columns: 60px repeat(4, 1fr) 160px;
          background: #f8f9fa;
          border-bottom: 1px solid #e9ecef;
        }
        
        .skeleton-header-cell {
          height: 40px;
          background: #e9ecef;
        }
        
        .skeleton-table-row {
          display: grid;
          grid-template-columns: 60px repeat(4, 1fr) 160px;
          border-bottom: 1px solid #f0f2f5;
          padding: 1rem 1.25rem;
        }
        
        .skeleton-cell {
          height: 24px;
          background: #f0f2f5;
          border-radius: 6px;
          position: relative;
          overflow: hidden;
        }
        
        .skeleton-cell::after {
          content: "";
          position: absolute;
          top: 0;
          left: -100%;
          width: 100%;
          height: 100%;
          background: linear-gradient(90deg, transparent, rgba(255,255,255,0.3), transparent);
          animation: skeleton-loading 1.5s infinite;
        }
        
        .skeleton-text.long { width: 80%; }
        .skeleton-text.medium { width: 60%; }
        .skeleton-text.short { width: 40%; }
        .skeleton-actions { display: flex; gap: 0.5rem; justify-content: center; }
        .skeleton-action { width: 36px; height: 36px; border-radius: 8px; }
        
        @keyframes skeleton-loading {
          to { left: 100%; }
        }
        
        /* ERROR CONTAINER */
        .erp-error-container {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          min-height: 60vh;
          text-align: center;
          padding: 2rem;
          background: white;
          border-radius: 16px;
          box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08);
          margin: 2rem;
        }
        
        .erp-error-icon {
          width: 80px;
          height: 80px;
          border-radius: 50%;
          background: rgba(244, 67, 54, 0.1);
          display: flex;
          align-items: center;
          justify-content: center;
          margin-bottom: 1.5rem;
          color: #F44336;
          font-size: 3rem;
        }
        
        .erp-error-container h3 {
          font-size: 1.8rem;
          color: #1a4b6d;
          margin-bottom: 1rem;
        }
        
        .erp-error-container p {
          color: #666;
          font-size: 1.1rem;
          max-width: 600px;
          margin-bottom: 1.5rem;
          line-height: 1.6;
        }
        
        .error-actions {
          display: flex;
          gap: 1rem;
          margin-top: 1rem;
        }
        
        /* LOADING CONTAINER */
        .erp-loading-container {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          min-height: 60vh;
          gap: 2rem;
          position: relative;
        }
        
        .erp-loading-spinner {
          position: relative;
          width: 80px;
          height: 80px;
        }
        
        .spinner-ring {
          position: absolute;
          width: 100%;
          height: 100%;
          border-radius: 50%;
          border: 4px solid transparent;
          border-top-color: #1a4b6d;
          animation: spin 1s linear infinite;
        }
        
        .spinner-ring:nth-child(2) {
          border-top-color: #0f3a4a;
          animation-delay: 0.1s;
        }
        
        .spinner-ring:nth-child(3) {
          border-top-color: rgba(26, 75, 109, 0.5);
          animation-delay: 0.2s;
        }
        
        .erp-loading-text {
          font-size: 1.35rem;
          font-weight: 600;
          color: #1a4b6d;
        }
        
        .loading-progress {
          width: 250px;
          height: 8px;
          background: #e9ecef;
          border-radius: 4px;
          overflow: hidden;
          margin-top: -1rem;
        }
        
        .progress-bar {
          height: 100%;
          background: linear-gradient(90deg, #1a4b6d 0%, #0f3a4a 100%);
          width: 35%;
          animation: progressPulse 1.8s ease-in-out infinite;
        }
        
        /* ANIMATIONS */
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(20px); }
          to { opacity: 1; transform: translateY(0); }
        }
        
        @keyframes slideDown {
          from { opacity: 0; transform: translateY(-30px); }
          to { opacity: 1; transform: translateY(0); }
        }
        
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        
        @keyframes pulse {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.05); }
        }
        
        @keyframes shake {
          0%, 100% { transform: translateX(0); }
          25% { transform: translateX(-3px); }
          75% { transform: translateX(3px); }
        }
        
        @keyframes float {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-3px); }
        }
        
        @keyframes blink {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.3; }
        }
        
        @keyframes progressPulse {
          0%, 100% { width: 35%; }
          50% { width: 65%; }
        }
        
        @keyframes blink-pulse {
          0%, 100% { 
            opacity: 1;
            box-shadow: 0 0 0 0 rgba(26, 75, 109, 0.5);
          }
          50% { 
            opacity: 0.7;
            box-shadow: 0 0 15px 5px rgba(26, 75, 109, 0.7);
          }
        }
        
        .blink {
          animation: blink 1.5s infinite;
        }
        
        .blink-pulse {
          animation: blink-pulse 2s ease-in-out infinite;
        }
        
        .pulse {
          animation: pulse 1.5s ease-in-out infinite;
        }
        
        .shake {
          animation: shake 0.5s ease-in-out;
        }
        
        .spin {
          animation: spin 1s linear infinite;
        }
        
        .animate-fade-in {
          animation: fadeIn 0.6s ease;
        }
        
        /* RESPONSIVE DESIGN */
@media (max-width: 992px) {
  .erp-table-responsive.table-container {
    display: none !important;
  }

  .fee-department-cards {
    display: block;
  }

  @media (max-width: 992px) {
    .controls-container {
      display: flex;
      flex-direction: row;
      align-items: center;
      gap: 0.75rem;
      padding: 1rem;
    }

    .search-box {
      flex: 1;
      min-width: 0;
      max-width: none;
    }

    .search-box input {
      height: 44px;
      box-sizing: border-box;
      font-size: 0.85rem;
      padding: 0.7rem 0.75rem 0.7rem 2.35rem;
    }

    .actions-group {
      flex-shrink: 0;
    }

    .refresh-btn {
      width: 44px;
      height: 44px;
      flex-shrink: 0;
    }

    .erp-table {
      min-width: 700px;
    }
  }
}

@media (max-width: 768px) {
  .erp-page-header {
    padding: 1.5rem;
    flex-direction: column;
    align-items: flex-start;
    gap: 1rem;
  }

  .erp-header-actions {
    width: 100%;
    margin-top: 0.5rem;
  }

  .erp-header-actions .erp-btn {
    width: 100%;
    justify-content: center;
  }

  /* =====================================================
     STATS - TABLET & MOBILE
     ===================================================== */

  .stats-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.75rem;
    width: 100%;
  }

  .stat-card {
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
    padding: 0.85rem;
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .stat-card-icon {
    width: 42px;
    height: 42px;
    min-width: 42px;
    flex-shrink: 0;
  }

  .stat-card-content {
    min-width: 0;
    width: 100%;
    flex: 1;
  }

  .stat-card-label {
    font-size: 0.82rem;
    line-height: 1.2;
    white-space: normal;
    overflow: visible;
    text-overflow: unset;
    word-break: normal;
  }

  .stat-card-value {
    font-size: 1.4rem;
    line-height: 1.2;
    white-space: normal;
    overflow: visible;
    text-overflow: unset;
    word-break: break-word;
    overflow-wrap: anywhere;
  }

  .erp-card-header {
    flex-direction: column;
    align-items: flex-start;
    gap: 0.75rem;
  }

  .structure-count {
    align-self: flex-end;
  }

  .erp-table {
    min-width: 600px;
  }

  .action-buttons {
    flex-direction: column;
    align-items: center;
  }

  .action-btn {
    width: 100%;
    margin-bottom: 0.5rem;
  }

  .empty-icon {
    width: 60px;
    height: 60px;
    font-size: 2rem;
  }

  .empty-state h3 {
    font-size: 1.5rem;
  }

  .skeleton-table-header,
  .skeleton-table-row {
    grid-template-columns: 60px 2fr 1fr 1fr 120px;
  }
}

@media (max-width: 480px) {
  .erp-table {
    min-width: 500px;
  }

  .erp-card-header h3 {
    font-size: 1.25rem;
  }

  .erp-card-header .erp-card-icon {
    font-size: 1.1rem;
  }

  .course-info {
    font-size: 0.9rem;
  }

  /* =====================================================
     STATS - SMALL MOBILE
     ===================================================== */

  .stat-card-label {
    font-size: 0.74rem;
    line-height: 1.15;
  }

  .stat-card-value {
    font-size: 1.2rem;
    line-height: 1.2;
    white-space: normal;
    overflow: visible;
    text-overflow: unset;
    word-break: break-word;
    overflow-wrap: anywhere;
  }

  .fee-amount {
    font-size: 1rem;
  }

  .erp-card-body {
    padding: 0.5rem;
  }

  .erp-table td {
    padding: 0.75rem;
    font-size: 0.9rem;
  }

  .erp-table th {
    padding: 0.75rem;
    font-size: 0.85rem;
  }
}

/* =====================================================
   FEE STRUCTURE - DEPARTMENT MOBILE/TABLET CARDS
   ===================================================== */

.fee-department-cards {
  display: none;
}

.fee-department-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 16px;
  overflow: hidden;
  margin-bottom: 1rem;
  box-shadow: 0 4px 16px rgba(15, 58, 74, 0.07);
}

.fee-department-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 1rem 1.1rem;
  background: #f5f9fc;
  border-bottom: 1px solid #e3ebf1;
}

.fee-department-title {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-width: 0;
}

.fee-department-icon {
  width: 42px;
  height: 42px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 10px;
  background: #e7f4fb;
  color: #1a4b6d;
  font-size: 1rem;
}

.fee-department-title span {
  display: block;
  margin-bottom: 0.15rem;
  color: #8493a3;
  font-size: 0.68rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.fee-department-title h4 {
  margin: 0;
  color: #1a4b6d;
  font-size: 1rem;
  font-weight: 700;
  line-height: 1.3;
}

.fee-department-count {
  flex-shrink: 0;
  padding: 0.35rem 0.65rem;
  border-radius: 20px;
  background: #e8f1f6;
  color: #1a4b6d;
  font-size: 0.72rem;
  font-weight: 700;
}

.fee-department-structures {
  padding: 0.75rem;
}

.fee-structure-mobile-card {
  padding: 1rem;
  background: #ffffff;
  border: 1px solid #e5ebf0;
  border-radius: 12px;
}

.fee-structure-mobile-card + .fee-structure-mobile-card {
  margin-top: 0.75rem;
}

.fee-mobile-card-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.75rem;
}

.fee-mobile-label {
  display: block;
  margin-bottom: 0.2rem;
  color: #8a98a7;
  font-size: 0.68rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.fee-mobile-card-top h5 {
  margin: 0;
  color: #1a4b6d;
  font-size: 0.95rem;
  font-weight: 700;
  line-height: 1.35;
}

.fee-mobile-details {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 0.75rem;
  margin-top: 1rem;
  padding-top: 0.9rem;
  border-top: 1px solid #edf1f4;
}

.fee-mobile-detail {
  display: flex;
  align-items: center;
  gap: 0.6rem;
}

.fee-mobile-detail > svg {
  color: #2e7d32;
  font-size: 1rem;
}

.fee-mobile-detail:last-child > svg {
  color: #6c757d;
}

.fee-mobile-detail span {
  display: block;
  color: #8a98a7;
  font-size: 0.68rem;
  font-weight: 600;
}

.fee-mobile-detail strong {
  display: block;
  margin-top: 0.1rem;
  color: #1a4b6d;
  font-size: 0.9rem;
  font-weight: 700;
}

.fee-mobile-actions {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0.5rem;
  margin-top: 1rem;
}

.fee-mobile-action {
  min-height: 38px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
  border: none;
  border-radius: 8px;
  font-size: 0.76rem;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.2s ease;
}

.fee-mobile-action.view {
  background: #e8f3ff;
  color: #1976d2;
}

.fee-mobile-action.edit {
  background: #fff3e5;
  color: #e68a00;
}

.fee-mobile-action.delete {
  background: #ffebeb;
  color: #d32f2f;
}

.fee-mobile-action:hover {
  transform: translateY(-1px);
}

/* TABLET */
@media (max-width: 992px) {
  .fee-desktop-table {
    display: none;
  }

  .fee-department-cards {
    display: block;
  }
}

/* MOBILE */
@media (max-width: 576px) {
  .fee-department-card-header {
    align-items: flex-start;
    flex-direction: column;
  }

  .fee-department-count {
    align-self: flex-start;
  }

  .fee-department-structures {
    padding: 0.65rem;
  }

  .fee-structure-mobile-card {
    padding: 0.85rem;
  }

  .fee-mobile-details {
    grid-template-columns: 1fr 1fr;
  }

  .fee-mobile-actions {
    grid-template-columns: 1fr;
  }

  .fee-mobile-action {
    min-height: 40px;
  }

  .controls-container {
    padding: 0.85rem;
    gap: 0.6rem;
  }

  .search-box input {
    height: 42px;
    font-size: 0.78rem;
  }

  .refresh-btn {
    width: 42px;
    height: 42px;
    border-radius: 9px;
  }

  .refresh-icon {
    font-size: 1.15rem;
  }
}

/* =====================================================
   FEE STRUCTURE HEADER - TABLET & MOBILE
   ===================================================== */

@media (max-width: 992px) {
  .erp-page-header {
    padding: 1.25rem;
    border-radius: 14px;
    margin-bottom: 1.25rem;
    gap: 1rem;
    flex-direction: column;
    align-items: stretch;
  }

  .erp-header-content {
    width: 100%;
    gap: 0.9rem;
    align-items: flex-start;
  }

  .erp-header-icon {
    width: 50px;
    height: 50px;
    flex-shrink: 0;
    font-size: 1.45rem;
    border-radius: 11px;
  }

  .erp-header-text {
    min-width: 0;
    flex: 1;
  }

  .erp-page-title {
    font-size: 1.65rem;
    line-height: 1.2;
    white-space: normal;
    overflow: visible;
    text-overflow: unset;
    word-break: normal;
  }

  .erp-page-subtitle {
    margin-top: 0.5rem;
    font-size: 0.9rem;
    line-height: 1.5;
    opacity: 0.85;
    white-space: normal;
    overflow-wrap: break-word;
  }

  .erp-header-actions {
    width: 100%;
  }

  .erp-header-actions .erp-btn {
    width: 100%;
    justify-content: center;
    padding: 0.8rem 1rem;
    font-size: 0.95rem;
  }
}

/* MOBILE */
@media (max-width: 576px) {
  .erp-page-header {
    padding: 1rem;
    border-radius: 12px;
    margin-bottom: 1rem;
  }

  .erp-header-content {
    gap: 0.75rem;
  }

  .erp-header-icon {
    width: 44px;
    height: 44px;
    font-size: 1.2rem;
    border-radius: 10px;
  }

  .erp-page-title {
    font-size: 1.3rem;
    line-height: 1.25;
  }

  .erp-page-subtitle {
    font-size: 0.8rem;
    line-height: 1.45;
    margin-top: 0.35rem;
  }

  .erp-header-actions {
    margin-top: 0.25rem;
  }

  .erp-header-actions .erp-btn {
    min-height: 44px;
    padding: 0.7rem 0.9rem;
    font-size: 0.9rem;
  }

  .erp-btn-icon {
    font-size: 1rem;
  }
}

/* Hide Fee Structures List header on tablet/mobile */
@media (max-width: 992px) {
  .erp-card-header {
    display: none;
  }
}
  
/* ================= FEE DELETE CONFIRMATION MODAL ================= */

.fee-delete-overlay {
  position: fixed;
  inset: 0;
  z-index: 10000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(15, 35, 48, 0.55);
  backdrop-filter: blur(5px);
  -webkit-backdrop-filter: blur(5px);
  animation: feeDeleteFadeIn 0.2s ease;
}

.fee-delete-modal {
  width: 100%;
  max-width: 520px;
  max-height: calc(100vh - 40px);
  overflow-y: auto;
  background: #ffffff;
  border-radius: 20px;
  box-shadow: 0 24px 70px rgba(0, 0, 0, 0.24);
  color: #123b4b;
  animation: feeDeleteSlideIn 0.25s ease;
}

.fee-delete-header {
  min-height: 82px;
  padding: 20px 24px 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.fee-delete-icon {
  width: 58px;
  height: 58px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  color: #f59e0b;
  background: #fff7e8;
  border: 2px solid #ffdfab;
  font-size: 25px;

}

.fee-delete-close {
  width: 38px;
  height: 38px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: 9px;
  background: transparent;
  color: #8494a7;
  font-size: 20px;
  cursor: pointer;
  transition: background 0.2s ease, color 0.2s ease;
}

.fee-delete-close:hover:not(:disabled) {
  background: #f1f5f9;
  color: #123b4b;
}

.fee-delete-body {
  padding: 16px 24px 24px;
}

.fee-delete-body h3 {
  margin: 0 0 10px;
  color: #123b4b;
  font-size: 24px;
  font-weight: 750;
  line-height: 1.3;
}

.fee-delete-description {
  margin: 0 0 22px;
  color: #64748b;
  font-size: 14px;
  line-height: 1.7;
}

.fee-delete-details {
  padding: 12px 18px;
  border: 1px solid #dbe7f1;
  border-radius: 14px;
  background: #eff5fa;
}

.fee-delete-detail-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 13px 0;
  border-bottom: 1px solid #d6e1eb;
  font-size: 14px;
}

.fee-delete-detail-row:last-child {
  border-bottom: none;
}

.fee-delete-detail-row > span {
  flex-shrink: 0;
  color: #64748b;
  font-weight: 600;
}

.fee-delete-detail-row strong {
  color: #123b4b;
  font-weight: 700;
  text-align: right;
  overflow-wrap: anywhere;
}

.fee-delete-warning {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  margin-top: 20px;
  padding: 15px;
  border: 1px solid #ffdfb0;
  border-radius: 12px;
  background: #fff8ee;
  color: #8b5a15;
  font-size: 13px;
  line-height: 1.6;
}

.fee-delete-warning svg {
  flex-shrink: 0;
  margin-top: 2px;
  color: #f59e0b;
  font-size: 17px;
}

.fee-delete-footer {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 12px;
  padding: 18px 24px;
  border-top: 1px solid #e3eaf1;
  background: #f1f5f9;
  border-radius: 0 0 20px 20px;
}

.fee-delete-cancel,
.fee-delete-confirm {
  min-height: 44px;
  padding: 0 18px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 650;
  cursor: pointer;
  transition: background 0.2s ease, transform 0.2s ease,
    box-shadow 0.2s ease;
}

.fee-delete-cancel {
  border: 1px solid transparent;
  background: transparent;
  color: #334155;
}

.fee-delete-cancel:hover:not(:disabled) {
  background: #e2e8f0;
}

.fee-delete-confirm {
  border: 1px solid #ef3434;
  background: #ef3434;
  color: #ffffff;
  box-shadow: 0 4px 10px rgba(239, 52, 52, 0.16);
}

.fee-delete-confirm:hover:not(:disabled) {
  background: #d92525;
  border-color: #d92525;
  box-shadow: 0 6px 14px rgba(239, 52, 52, 0.25);
  transform: translateY(-1px);
}

.fee-delete-cancel:disabled,
.fee-delete-confirm:disabled,
.fee-delete-close:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.fee-delete-spinner {
  animation: feeDeleteSpin 0.8s linear infinite;
}

@keyframes feeDeleteFadeIn {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes feeDeleteSlideIn {
  from {
    opacity: 0;
    transform: translateY(12px) scale(0.98);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

@keyframes feeDeleteSpin {
  to { transform: rotate(360deg); }
}

@media (max-width: 576px) {
  .fee-delete-overlay {
    padding: 12px;
  }

  .fee-delete-modal {
    max-height: calc(100vh - 24px);
    border-radius: 16px;
  }

  .fee-delete-header {
    padding: 16px 18px 0;
  }

  .fee-delete-body {
    padding: 12px 18px 20px;
  }

  .fee-delete-body h3 {
    font-size: 21px;
  }

  .fee-delete-footer {
    padding: 14px 18px;
    gap: 8px;
  }

  .fee-delete-cancel,
  .fee-delete-confirm {
    min-height: 42px;
    padding: 0 12px;
    font-size: 12px;
  }
}

@media (max-width: 1450px) {
  .fee-structures-list .standard-table-container {
    overflow-x: hidden;
  }

  .fee-structures-list .standard-table,
  .fee-structures-list .standard-table tbody {
    display: block;
    width: 100%;
    min-width: 0;
  }

  .fee-structures-list .standard-table thead {
    display: none;
  }

  .fee-structures-list .standard-table tbody tr {
    display: block;
    width: 100%;
    box-sizing: border-box;
    margin: 0 0 10px;
    padding: 6px 12px;
    border: 1px solid #e4ebf1;
    border-radius: 12px;
    background: #fff;
    box-shadow: 0 2px 8px rgba(15, 58, 74, 0.06);
  }

  .fee-structures-list .standard-table tbody td {
    display: grid;
    grid-template-columns: minmax(88px, 34%) minmax(0, 1fr);
    align-items: center;
    gap: 8px;
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
    padding: 9px 0;
    border-bottom: 1px solid #edf2f6;
    overflow-wrap: anywhere;
  }

  .fee-structures-list .standard-table tbody td::before {
    content: attr(data-label);
    color: #64748b;
    font-size: 0.72rem;
    font-weight: 700;
  }

  .fee-structures-list .standard-table tbody td:last-child {
    border-bottom: 0;
  }

  .fee-structures-list .standard-table-actions-cell {
    min-width: 0;
  }

  .fee-structures-list .standard-table-actions {
    justify-content: flex-start;
    flex-wrap: wrap;
    gap: 6px;
    min-width: 0;
  }

  .controls-container {
    align-items: stretch;
    gap: 8px;
    padding: 12px;
  }

  .fee-structure-page .controls-container .search-box {
    flex: 1 1 0;
  }

  .fee-structure-page .controls-container .refresh-btn {
    width: 42px;
    min-width: 42px;
    height: 42px;
    flex: 0 0 42px;
  }

  .fee-structure-page .controls-container .refresh-btn span {
    display: none;
  }
}

.fee-structure-page .fee-structure-stats-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.75rem;
  
}

.fee-structure-page .fee-structure-stat-card {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  height: 64px;
  min-height: 64px;
  min-width: 0;
  box-sizing: border-box;
  padding: 0.75rem 1rem;
  margin: 0;
  background: #fff;
  border: 1px solid #e9ecef;
  border-left: 4px solid transparent;
  border-radius: 12px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.06);
  height: 90px;
}

.fee-structure-page .fee-structure-stat-card .stat-card-icon {
  width: 35px;
  height: 35px;
  min-width: 32px;
  flex: 0 0 32px;
}

.fee-structure-page .fee-structure-stat-card .stat-card-content {
  display: flex;
  flex: 1;
  flex-direction: column;
  justify-content: center;
  min-width: 0;
  gap: 0.1rem;
}

.fee-structure-page .fee-structure-stat-card .stat-card-label {
  margin: 0;
  font-size: 0.95rem;
  line-height: 1.8;
  font-weight: 700;
  color: #0e3746;
}

.fee-structure-page .fee-structure-stat-card .stat-card-value {
  font-size: 1.25rem;
  line-height: 1.2;
}

@media (max-width: 768px) {
  .fee-structure-page .fee-structure-stats-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .fee-structure-page .fee-structure-stat-card {
    height: auto;
    min-height: 72px;
    padding: 0.85rem;
  }

  .fee-structure-page .fee-structure-stat-card .stat-card-icon {
    width: 42px;
    height: 42px;
    min-width: 42px;
    flex-basis: 42px;
  }

  .fee-structure-page .fee-structure-stat-card .stat-card-label {
    font-size: 0.82rem;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .fee-structure-page .fee-structure-stat-card .stat-card-value {
    font-size: 1.4rem;
    white-space: normal;
    overflow-wrap: anywhere;
    word-break: break-word;
  }
}

@media (max-width: 480px) {
  .fee-structure-page .fee-structure-stat-card .stat-card-label {
    font-size: 0.74rem;
  }

  .fee-structure-page .fee-structure-stat-card .stat-card-value {
    font-size: 1.2rem;
  }
}

.fee-structure-page .fee-filter-header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 20px 8px;
  border-bottom: 1px solid #e2e8f0;
  margin-bottom: 8px;
}

.fee-structure-page .fee-filter-header-icon {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: #e4f2f5;
  color: #0e5362;
  flex-shrink: 0;
}

.fee-structure-page .fee-filter-header-copy h3 {
  margin: 0;
  font-size: 1rem;
  font-weight: 700;
  color: #0f3a4a;
}

.fee-structure-page .fee-filter-header-copy p {
  margin: 2px 0 0;
  font-size: 0.8rem;
  color: #64748b;
}

.fee-structure-page .fee-filter-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: end;
  gap: 12px 14px;
  padding: 12px 20px 12px;
}

.fee-structure-page .fee-filter-meta {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 4px 0 0;
}

.fee-structure-page .fee-filter-count {
  font-size: 0.82rem;
  color: #475569;
  font-weight: 600;
}

.fee-structure-page .fee-active-filters {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.fee-structure-page .fee-active-chip {
  border: 1px solid #dce6ef;
  background: #f1f7f9;
  color: #0e5362;
  border-radius: 999px;
  padding: 4px 10px;
  font-size: 0.75rem;
  font-weight: 600;
  cursor: pointer;
}

.fee-structure-page .fee-search-clear {
  position: absolute;
  right: 10px;
  top: 50%;
  transform: translateY(-50%);
  border: none;
  background: transparent;
  color: #64748b;
  font-size: 1.1rem;
  cursor: pointer;
  line-height: 1;
}

.fee-structure-page .fee-filter-search {
  grid-column: 1 / -1;
  width: 100%;
  max-width: none;
  position: relative;
}

.fee-structure-page .fee-filter-actions {
  grid-column: 1 / -1;
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 10px;
  padding-top: 6px;
  margin-top: 0;
}

.fee-structure-page .fee-filter-grid .search-box input {
  box-sizing: border-box;
  height: 46px;
  padding-top: 0.65rem;
  padding-bottom: 0.65rem;
}

.fee-structure-page .fee-filter-field {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 6px;
}

.fee-structure-page .fee-filter-field label {
  color: #475569;
  font-size: 0.82rem;
  font-weight: 600;
}

.fee-structure-page .fee-filter-select {
  width: 100%;
  min-width: 0;
  height: 44px;
  padding: 0 12px;
  border: 1px solid #dce6ef;
  border-radius: 9px;
  background-color: #fff;
  color: #0e3746;
  font-size: 0.9rem;
}

.fee-structure-page .fee-filter-select:focus {
  border-color: #22b8e6;
  outline: none;
  box-shadow: 0 0 0 3px rgba(34, 184, 230, 0.14);
}

.fee-structure-page .fee-reset-btn {
  min-height: 44px;
  padding: 0 16px;
  border: 1px solid #dce6ef;
  border-radius: 9px;
  background: #f5f8fa;
  color: #164e63;
  font-size: 0.88rem;
  font-weight: 600;
  cursor: pointer;
  transition: background-color 180ms ease, border-color 180ms ease;
}

.fee-structure-page .fee-reset-btn:hover {
  background: #eaf2f5;
  border-color: #bdd2dc;
}

.fee-structure-page .fee-filter-actions .refresh-btn {
  width: auto;
  min-width: 104px;
  height: 44px;
  padding: 0 14px;
}

@media (max-width: 767.98px) {
  .fee-structure-page .fee-filter-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
    padding: 14px;
  }

  .fee-structure-page .fee-filter-search,
  .fee-structure-page .fee-filter-actions {
    grid-column: 1;
  }

  .fee-structure-page .fee-filter-grid .search-box input {
    height: 44px;
  }

  .fee-structure-page .fee-filter-actions .refresh-btn {
    width: 42px;
    min-width: 42px;
    height: 42px;
    padding: 0;
  }
}
      `}</style>

      
    </div>
  );
}