import { useCallback, useContext, useEffect, useRef, useState } from "react";

import { Navigate, useNavigate } from "react-router-dom";

import { AuthContext } from "../../../auth/AuthContext";

import api from "../../../api/axios";

import Loading from "../../../components/Loading";
import StandardListView from "../../../components/StandardListView/StandardListView";
import Breadcrumb from "../../../components/Breadcrumb";
import Pagination from "../../../components/Pagination";
import PageHeader from "../../../components/PageHeader";
import useRole from "../../../hooks/useRole";
import { formatSubjectType } from "../../../utils/resultFormatters.util";

import ConfirmModal from "../../../components/ConfirmModal";
import ActionIconButton from "../../../components/common/ActionIconButton";
import SearchableSelect from "../../../components/SearchableSelect";
import { logger } from "../../../utils/logger";
import { toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";

import {
  FaBook,
  FaTrash,
  FaEdit,
  FaLayerGroup,
  FaAward,
  FaChalkboardTeacher,
  FaSearch,
  FaFilter,
  FaPlus,
  FaArrowLeft,
  FaCheckCircle,
  FaTimesCircle,
  FaExclamationTriangle,
  FaClock,
  FaUsers,
  FaGraduationCap,
  FaChevronDown,
  FaChevronUp,
  FaEye,
} from "react-icons/fa";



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

const isActiveOption = (option) =>
  option?.status === "ACTIVE" && option.isActive !== false;

const getSemesterOptions = (course) => {
  const duration = Number(course?.durationSemesters);
  const semesterCount =
    Number.isInteger(duration) && duration > 0 ? duration : 8;

  return Array.from({ length: semesterCount }, (_, index) => index + 1);
};



export default function SubjectList() {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const { canCreate, canEdit, canDelete, hasAccess } = useRole();



  const [departments, setDepartments] = useState([]);

  const [courses, setCourses] = useState([]);

  const [subjects, setSubjects] = useState([]);

  const savedSubjectFilters = JSON.parse(
    sessionStorage.getItem("subjectListFilters") || "null"
  );

  const [selectedDepartment, setSelectedDepartment] = useState(
    savedSubjectFilters?.department || ""
  );

  const [selectedCourse, setSelectedCourse] = useState(
    savedSubjectFilters?.course || ""
  );

  const [selectedSemester, setSelectedSemester] = useState(
    savedSubjectFilters?.semester || ""
  );

  const [loading, setLoading] = useState(true);
  const [loadingCourses, setLoadingCourses] = useState(false);
  const [loadingSubjects, setLoadingSubjects] = useState(false);
  const [error, setError] = useState(null);
  const filtersRestoreStarted = useRef(false);
  const [lifecycleModal, setLifecycleModal] = useState({
    isOpen: false,
    item: null,
    type: null, // "deactivate" | "reactivate"
    loading: false,
  });

  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const ITEMS_PER_PAGE = 10;


  useEffect(() => {

    if (!user || (user.role !== "COLLEGE_ADMIN" && user.role !== "PRINCIPAL")) {

      return;

    }



    const fetchDepartments = async () => {

      try {

        const res = await api.get("/departments");

        const departmentsData = Array.isArray(res.data) ? res.data :

                                Array.isArray(res.data.departments) ? res.data.departments :

                                Array.isArray(res.data.data) ? res.data.data : [];

        setDepartments(departmentsData);

      } catch (err) {

        const statusCode = err.response?.status;

        const errorCode = err.response?.data?.code;

        const backendMessage = err.response?.data?.message;

        const errorMessage = backendMessage || "Failed to load departments.";



        logger.error("Error fetching departments:", statusCode, errorCode);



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

    };



    fetchDepartments();

  }, [user]);



  if (!user) return <Navigate to="/login" />;

  if (user.role !== "COLLEGE_ADMIN" && user.role !== "PRINCIPAL")

    return <Navigate to="/dashboard" replace />;



  /* ================= FETCH COURSES BY DEPARTMENT ================= */

  const fetchCourses = useCallback(async (deptId, preserveSelection = false) => {
    setLoadingCourses(true);

    try {

      const res = await api.get(`/courses/department/${deptId}`);

      const coursesData = Array.isArray(res.data) ? res.data :

                          Array.isArray(res.data.courses) ? res.data.courses :

                          Array.isArray(res.data.data) ? res.data.data : [];

      const activeCourses = coursesData.filter(isActiveOption);
      setCourses(activeCourses);



      if (!preserveSelection) {


        setSelectedCourse("");


        setSelectedSemester("");


        setSubjects([]);


      }



      return activeCourses;

    } catch (err) {

      const statusCode = err.response?.status;

      const errorCode = err.response?.data?.code;

      const backendMessage = err.response?.data?.message;

      const errorMessage = backendMessage || "Failed to load courses.";



      logger.error("Error fetching courses:", statusCode, errorCode);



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

      setCourses([]);
      setSelectedSemester("");
    } finally {
      setLoadingCourses(false);
    }
  }, []);

  useEffect(() => {
    if (loading || selectedDepartment) return;

    const availableDepartments = departments.filter(isActiveOption);
    if (availableDepartments.length !== 1) return;

    const departmentId = String(availableDepartments[0]._id);
    setSelectedDepartment(departmentId);
    setSelectedCourse("");
    setSelectedSemester("");
    setSubjects([]);
    sessionStorage.setItem(
      "subjectListFilters",
      JSON.stringify({
        department: departmentId,
        course: "",
        semester: "",
      }),
    );
    fetchCourses(departmentId);
  }, [departments, fetchCourses, loading, selectedDepartment]);

  /* ================= FETCH SUBJECTS BY COURSE ================= */
  const fetchSubjects = useCallback(async (courseId, semester = "") => {
    setLoadingSubjects(true);

    setError(null);

    try {

      const res = await api.get(`/subjects/course/${courseId}`, {
        params: {
          ...(semester ? { semester } : {}),
          includeInactive: true,
        },
      });

      const subjectsData = Array.isArray(res.data) ? res.data :

                           Array.isArray(res.data.subjects) ? res.data.subjects :

                           Array.isArray(res.data.data) ? res.data.data : [];

      setSubjects(subjectsData);

    } catch (err) {

      const statusCode = err.response?.status;

      const errorCode = err.response?.data?.code;

      const backendMessage = err.response?.data?.message;

      const errorMessage = backendMessage || "Failed to load subjects.";



      logger.error("Error fetching subjects:", statusCode, errorCode);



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

      setSubjects([]);

    } finally {
      setLoadingSubjects(false);
    }
  }, []);



  /* ================= RESTORE SUBJECT LIST FILTERS ================= */

  useEffect(() => {
    const savedFilters = JSON.parse(
      sessionStorage.getItem("subjectListFilters") || "null"
    );

    if (filtersRestoreStarted.current || !savedFilters?.department) return;
    filtersRestoreStarted.current = true;

    const restoreFilters = async () => {
      try {
        setSelectedDepartment(savedFilters.department);

        const coursesData = await fetchCourses(
          savedFilters.department,
          true
        );

        if (!savedFilters.course) return;

        const savedCourseExists = coursesData?.some(
          (course) => course._id === savedFilters.course
        );

        if (!savedCourseExists) {
          sessionStorage.removeItem("subjectListFilters");
          setSelectedDepartment("");
          setSelectedCourse("");
          setSelectedSemester("");
          setSubjects([]);
          return;
        }

        const restoredCourse = coursesData.find(
          (course) => course._id === savedFilters.course
        );
        const semesterOptions = getSemesterOptions(restoredCourse);
        const requestedSemester = String(savedFilters.semester || "");
        const restoredSemester = semesterOptions.includes(
          Number(requestedSemester),
        )
          ? requestedSemester
          : isActiveOption(restoredCourse) && semesterOptions.length === 1
            ? String(semesterOptions[0])
            : "";

        setSelectedCourse(savedFilters.course);
        setSelectedSemester(restoredSemester);
        sessionStorage.setItem(
          "subjectListFilters",
          JSON.stringify({
            department: savedFilters.department,
            course: savedFilters.course,
            semester: restoredSemester,
          }),
        );

        await fetchSubjects(
          savedFilters.course,
          restoredSemester
        );
      } catch (err) {
        console.error("Error restoring subject list filters:", err);
      }
    };

    restoreFilters();
  }, [fetchCourses, fetchSubjects, user]);

  useEffect(() => {
    if (loadingCourses || !selectedDepartment || selectedCourse) return;

    const availableCourses = courses.filter(isActiveOption);
    if (availableCourses.length !== 1) return;

    const course = availableCourses[0];
    const courseId = String(course._id);
    const semesterOptions = getSemesterOptions(course);
    const semester =
      semesterOptions.length === 1 ? String(semesterOptions[0]) : "";

    setSelectedCourse(courseId);
    setSelectedSemester(semester);
    sessionStorage.setItem(
      "subjectListFilters",
      JSON.stringify({
        department: selectedDepartment,
        course: courseId,
        semester,
      }),
    );
    fetchSubjects(courseId, semester);
  }, [
    courses,
    fetchSubjects,
    loadingCourses,
    selectedCourse,
    selectedDepartment,
  ]);

  useEffect(() => {
  setPage(1);
}, [
  searchTerm,
  selectedDepartment,
  selectedCourse,
  selectedSemester,
]);


  /* ================= FILTERING ================= */

  const getFilteredSubjects = () => {

    return subjects.filter(subject => 

      subject.name.toLowerCase().includes(searchTerm.toLowerCase()) ||

      subject.code.toLowerCase().includes(searchTerm.toLowerCase()) ||

      (subject.teacher_id?.name && subject.teacher_id.name.toLowerCase().includes(searchTerm.toLowerCase()))

    );

  };



  /* ================= DEACTIVATE / REACTIVATE LIFECYCLE ================= */
  const handleOpenDeactivateModal = (subject) => {
    setLifecycleModal({
      isOpen: true,
      item: subject,
      type: "deactivate",
      loading: false,
    });
  };

  const handleOpenReactivateModal = (subject) => {
    setLifecycleModal({
      isOpen: true,
      item: subject,
      type: "reactivate",
      loading: false,
    });
  };

  const handleLifecycleConfirm = async () => {
    const { item, type } = lifecycleModal;
    if (!item) return;

    setLifecycleModal((prev) => ({ ...prev, loading: true }));
    try {
      const endpoint = `/subjects/${item._id}/${type}`;
      const res = await api.put(endpoint);
      const updatedSubject = res.data?.data?.subject;

      toast.success(
        res.data?.message ||
          (type === "deactivate"
            ? `"${item.name}" deactivated successfully`
            : `"${item.name}" reactivated successfully`)
      );

      // In-place update without full reload
      setSubjects((prev) =>
        prev.map((s) =>
          s._id === item._id
            ? {
                ...s,
                ...(updatedSubject || {}),
                status: type === "deactivate" ? "INACTIVE" : "ACTIVE",
                isActive: type !== "deactivate",
              }
            : s
        )
      );

      setLifecycleModal({
        isOpen: false,
        item: null,
        type: null,
        loading: false,
      });
    } catch (err) {
      logger.error(`Error during subject ${type}:`, err);
      const serverMessage =
        err.response?.data?.message ||
        `Failed to ${type} subject. Please try again.`;
      toast.error(serverMessage);
      setLifecycleModal((prev) => ({ ...prev, loading: false }));
    }
  };
  /* ================= ERROR STATE ================= */

  if (error && !loading) {

    const departmentOptions = departments.map((dept) => ({
    value: String(dept._id),
    label: dept.code ? `${dept.name} (${dept.code})` : dept.name,
    keywords: `${dept.name || ""} ${dept.code || ""}`.trim(),
  }));

  const courseOptions = courses.filter(isActiveOption).map((course) => ({
    value: String(course._id),
    label: course.code ? `${course.name} (${course.code})` : course.name,
    keywords: `${course.name || ""} ${course.code || ""}`.trim(),
  }));

  const coursePlaceholder = loadingCourses
    ? selectedCourse &&
      !courses.some((course) => String(course._id) === selectedCourse)
      ? "Loading selected course..."
      : "Loading courses..."
    : "-- Select Course --";

  return (

      <ApiError

        title="Subject Loading Error"

        message={error.message}

        statusCode={error.statusCode}

        errorCode={error.errorCode}

        onRetry={() => {

          setError(null);

          if (selectedDepartment) fetchCourses(selectedDepartment);

          if (selectedCourse) fetchSubjects(selectedCourse, selectedSemester);

        }}

        onGoBack={() => navigate(-1)}

      />

    );

  }



  /* ================= LOADING STATE ================= */

if (loading) {
  const departmentOptions = departments.map((dept) => ({
    value: String(dept._id),
    label: dept.code ? `${dept.name} (${dept.code})` : dept.name,
    keywords: `${dept.name || ""} ${dept.code || ""}`.trim(),
  }));

  const courseOptions = courses.filter(isActiveOption).map((course) => ({
    value: String(course._id),
    label: course.code ? `${course.name} (${course.code})` : course.name,
    keywords: `${course.name || ""} ${course.code || ""}`.trim(),
  }));

  const coursePlaceholder = loadingCourses
    ? selectedCourse &&
      !courses.some((course) => String(course._id) === selectedCourse)
      ? "Loading selected course..."
      : "Loading courses..."
    : "-- Select Course --";

  return (
    <div className="parent-portal-wrapper">
      <div
        className="parent-portal-container parent-loading-container"
        style={{ minHeight: "70vh" }}
      >
        <Loading
          size="md"
          color="primary"
          text="Subject List..."
        />
      </div>
    </div>
  );
}



  const filteredSubjects = getFilteredSubjects();

  const totalPages = Math.ceil(
    filteredSubjects.length / ITEMS_PER_PAGE
  );

  const paginatedSubjects = filteredSubjects.slice(
    (page - 1) * ITEMS_PER_PAGE,
    page * ITEMS_PER_PAGE
  );

  const columns = [
    {
      key: "name",
      label: "Subject Name",
      sortable: true,
      width: "30%",
      render: (subject) => (
        <div className="subject-name">
          <div className="subject-icon">
            <FaGraduationCap />
          </div>

          <div className="subject-details">
            <div className="subject-title">
              {subject.name}
            </div>

            <div className="subject-meta">
              <div className="subject-main-badges">
                {subject.course_id?.name && (
                  <>
                    <span className="course-badge">
                      {subject.course_id.name}
                    </span>

                    <span className="dept-badge">
                      {selectedDeptName}
                    </span>
                  </>
                )}
              </div>

              {subject.subjectType && (
                <div className="subject-type-row">
                  <span className="subject-type-badge">
                    {formatSubjectType(subject.subjectType)}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      ),
    },

    {
      key: "code",
      label: "Code",
      sortable: true,
      width: "13%",
      render: (subject) => (
        <span className="subject-code-badge">
          {subject.code}
        </span>
      ),
    },

    {
      key: "semester",
      label: "Semester",
      sortable: true,
      width: "10%",
      render: (subject) => (
        <span className="semester-badge">
          <FaClock className="semester-icon" />
          Sem {subject.semester}
        </span>
      ),
    },

    {
      key: "credits",
      label: "Credits",
      sortable: true,
      width: "8%",
      render: (subject) => (
        <span className="credits-badge">
          <FaAward className="credits-icon" />
          {subject.credits}
        </span>
      ),
    },

    {
      key: "teacher",
      label: "Teacher",
      sortable: false,
      width: "16%",
      render: (subject) => (
        subject.teacher_id?.name ? (
          <div className="teacher-info">
            <div className="teacher-avatar">
              {subject.teacher_id.name.charAt(0).toUpperCase()}
            </div>

            <div className="teacher-details">
              <div className="teacher-name">
                {subject.teacher_id.name}
              </div>

              <div className="teacher-role">
                {subject.teacher_id.designation || "Faculty"}
              </div>
            </div>
          </div>
        ) : (
          <span className="not-assigned">
            Not Assigned
          </span>
        )
      ),
    },

    {
      key: "status",
      label: "Status",
      sortable: true,
      width: "105px",
      render: (subject) => {
        const isActive = subject.status === "ACTIVE" && subject.isActive !== false;

        const departmentOptions = departments.map((dept) => ({
    value: String(dept._id),
    label: dept.code ? `${dept.name} (${dept.code})` : dept.name,
    keywords: `${dept.name || ""} ${dept.code || ""}`.trim(),
  }));

  const courseOptions = courses.filter(isActiveOption).map((course) => ({
    value: String(course._id),
    label: course.code ? `${course.name} (${course.code})` : course.name,
    keywords: `${course.name || ""} ${course.code || ""}`.trim(),
  }));

  const coursePlaceholder = loadingCourses
    ? selectedCourse &&
      !courses.some((course) => String(course._id) === selectedCourse)
      ? "Loading selected course..."
      : "Loading courses..."
    : "-- Select Course --";

  return (
          <span
            className={`department-status ${
              isActive ? "active" : "inactive"
            }`}
          >
            <span className="status-dot" />
            {isActive ? "Active" : "Inactive"}
          </span>
        );
      },
    },

    {
      key: "actions",
      label: "Actions",
      sortable: false,
      width: "170px",
      render: (subject) => {
        const isSubjectActive = subject.status === "ACTIVE" && subject.isActive !== false;
        const canManage = canEdit("subjects");

        const departmentOptions = departments.map((dept) => ({
    value: String(dept._id),
    label: dept.code ? `${dept.name} (${dept.code})` : dept.name,
    keywords: `${dept.name || ""} ${dept.code || ""}`.trim(),
  }));

  const courseOptions = courses.filter(isActiveOption).map((course) => ({
    value: String(course._id),
    label: course.code ? `${course.name} (${course.code})` : course.name,
    keywords: `${course.name || ""} ${course.code || ""}`.trim(),
  }));

  const coursePlaceholder = loadingCourses
    ? selectedCourse &&
      !courses.some((course) => String(course._id) === selectedCourse)
      ? "Loading selected course..."
      : "Loading courses..."
    : "-- Select Course --";

  return (
          <div className="standard-table-actions erp-staff-actions erp-dept-actions">
            {(hasAccess("subjects") || hasAccess("subjects-view")) && (
              <ActionIconButton
                icon={FaEye}
                className="view-btn"
                ariaLabel={`View details of ${subject.name}`}
                tooltip={`View details of ${subject.name}`}
                onClick={() => {
                  sessionStorage.setItem(
                    "subjectListFilters",
                    JSON.stringify({
                      department: selectedDepartment,
                      course: selectedCourse,
                      semester: selectedSemester,
                    })
                  );
                  navigate(`/subjects/view/${subject._id}`);
                }}
              />
            )}

            {canManage && (
              <ActionIconButton
                icon={FaEdit}
                className="edit-btn"
                ariaLabel={`Edit ${subject.name}`}
                tooltip={`Edit ${subject.name}`}
                onClick={() => navigate(`/subjects/edit/${subject._id}`)}
              />
            )}

            {canManage && isSubjectActive && (
              <ActionIconButton
                icon={FaTimesCircle}
                className="deactivate-btn"
                ariaLabel={`Deactivate ${subject.name}`}
                tooltip={`Deactivate ${subject.name}. It will no longer be available for new timetable slots, exams or marks entry.`}
                onClick={() => handleOpenDeactivateModal(subject)}
              />
            )}

            {canManage && !isSubjectActive && (
              <ActionIconButton
                icon={FaCheckCircle}
                className="reactivate-btn"
                ariaLabel={`Reactivate ${subject.name}`}
                tooltip={`Reactivate ${subject.name}. Makes it available again.`}
                onClick={() => handleOpenReactivateModal(subject)}
              />
            )}
          </div>
        );
      },
    },
  ];

  const selectedDeptName = Array.isArray(departments) ? departments.find(d => d._id === selectedDepartment)?.name || "Select Department" : "Select Department";

  const selectedCourseData = Array.isArray(courses) ? courses.find(c => c._id === selectedCourse) : undefined;

  const selectedCourseName = selectedCourseData?.name || "Select Course";

  const semesterOptions = getSemesterOptions(selectedCourseData);



  const departmentOptions = departments.map((dept) => ({
    value: String(dept._id),
    label: dept.code ? `${dept.name} (${dept.code})` : dept.name,
    keywords: `${dept.name || ""} ${dept.code || ""}`.trim(),
  }));

  const courseOptions = courses.filter(isActiveOption).map((course) => ({
    value: String(course._id),
    label: course.code ? `${course.name} (${course.code})` : course.name,
    keywords: `${course.name || ""} ${course.code || ""}`.trim(),
  }));

  const coursePlaceholder = loadingCourses
    ? selectedCourse &&
      !courses.some((course) => String(course._id) === selectedCourse)
      ? "Loading selected course..."
      : "Loading courses..."
    : "-- Select Course --";

  return (

    <div className="erp-page erp-viewport-min-100" style={{ background: "linear-gradient(180deg, #f0f4f8 0%, #e8eef5 100%)", paddingBottom: "4px" }}>

      {/* BREADCRUMBS */}

      <div className="course-breadcrumb-wrapper">

      <Breadcrumb

        items={[

          { label: "Dashboard", path: "/dashboard" },
          { label: "Courses" },
          { label: "Subject Management" }
        ]}

      />

      </div>



{/* PAGE HEADER */}

<PageHeader
  icon={FaBook}
  title="Subject Management"
  subtitle="Manage academic subjects by department and course"
  actions={
    <button
      type="button"
      onClick={() => navigate("/dashboard")}
      aria-label="Back to Dashboard"
      title="Back to Dashboard"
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
      <span>Back to Dashboard</span>
    </button>
  }
/>



      {/* FILTERS CARD */}

      <div className="erp-card animate-fade-in">

        <div className="erp-card-header">

          <h3>

            <FaFilter className="erp-card-icon" />

            Filter Subjects

          </h3>

        </div>

        <div className="erp-card-body">

          <div className="filter-grid">

            <div className="filter-group">

              <label className="filter-label">

                <FaLayerGroup className="filter-icon" />

                <span>Department</span>
              </label>
              <div className="filter-select-wrapper">
                <SearchableSelect
                  name="department_id"
                  value={selectedDepartment}
                  onChange={(e) => {
                    const departmentId = e.target.value;

                    setSelectedDepartment(departmentId);
                    setSelectedCourse("");
                    setSelectedSemester("");
                    setSubjects([]);

                    if (departmentId) {
                      sessionStorage.setItem(
                        "subjectListFilters",
                        JSON.stringify({
                          department: departmentId,
                          course: "",
                          semester: "",
                        })
                      );

                      fetchCourses(departmentId);
                    } else {
                      setCourses([]);
                      sessionStorage.removeItem("subjectListFilters");
                    }
                  }}
                  options={departmentOptions}
                  placeholder={loading ? "Loading departments..." : "-- Select Department --"}
                  searchPlaceholder="Search department by name or code..."
                  aria-label="Select department"
                  disabled={loading}
                />
              </div>

            </div>



            <div className="filter-group">

              <label className="filter-label">

                <FaAward className="filter-icon" />

                <span>Course</span>

              </label>

              <div className="filter-select-wrapper">
                <SearchableSelect
                  name="course_id"
                  value={selectedCourse}
                  disabled={!selectedDepartment || loadingCourses}
                  onChange={(e) => {
                    const courseId = e.target.value;
                    const course = courses.find(
                      (item) => String(item._id) === courseId,
                    );
                    const courseSemesters = getSemesterOptions(course);
                    const semester =
                      isActiveOption(course) && courseSemesters.length === 1
                        ? String(courseSemesters[0])
                        : "";

                    setSelectedCourse(courseId);
                    setSelectedSemester(semester);

                    if (courseId) {
                      sessionStorage.setItem(
                        "subjectListFilters",
                        JSON.stringify({
                          department: selectedDepartment,
                          course: courseId,
                          semester,
                        })
                      );

                      fetchSubjects(courseId, semester);
                    } else {
                      sessionStorage.setItem(
                        "subjectListFilters",
                        JSON.stringify({
                          department: selectedDepartment,
                          course: "",
                          semester: "",
                        })
                      );
                      setSubjects([]);
                    }
                  }}
                  options={courseOptions}
                  placeholder={coursePlaceholder}
                  searchPlaceholder="Search course by name or code..."
                  aria-label="Select course"
                />
              </div>

            </div>



            <div className="filter-group">

              <label className="filter-label">

                <FaClock className="filter-icon" />

                <span>Semester</span>

              </label>

              <div className="filter-select-wrapper">

                <select

                  className="filter-select"

                  value={selectedSemester}

                  disabled={!selectedCourse}

                  onChange={(e) => {
                    const semester = e.target.value;

                    setSelectedSemester(semester);

                    if (selectedCourse) {
                      sessionStorage.setItem(
                        "subjectListFilters",
                        JSON.stringify({
                          department: selectedDepartment,
                          course: selectedCourse,
                          semester,
                        })
                      );

                      fetchSubjects(selectedCourse, semester);
                    }
                  }}

                >

                  <option value="">-- Select Semester --</option>

                  {semesterOptions.map((semester) => (

                    <option key={semester} value={semester}>

                      Semester {semester}

                    </option>

                  ))}

                </select>

                <div className="filter-select-arrow">

                  <FaChevronDown />

                </div>

              </div>

            </div>



            {selectedCourse && (

              <div className="filter-actions">

                {canCreate('subjects') && (

                  <button

                    className="add-subject-btn"

                    onClick={() => navigate(`/subjects/add?courseId=${selectedCourse}`)}

                  >

                    <FaPlus className="erp-btn-icon" />

                    <span>Add Subject</span>

                  </button>

                )}

              </div>

            )}

          </div>

        </div>

      </div>
      {/* SUBJECTS SECTION */}

      {/* SUBJECTS LIST */}

  {selectedCourse && (
  <>
  <div className="subject-list-view">
    <StandardListView
    
      title={`${selectedCourseName} Subjects`}
      icon={FaBook}
      count={filteredSubjects.length}
      search={{
        value: searchTerm,
        onChange: setSearchTerm,
        placeholder: "Search subjects...",
      }}
      columns={columns}
      data={paginatedSubjects}
      loading={loadingSubjects}
      emptyState={{
        // Keep your existing emptyState configuration.
      }}
    />
    </div>

    {totalPages > 1 && (
      
        <Pagination
          page={page}
          totalPages={totalPages}
          setPage={setPage}
        />
    
    )}
  </>
)}


      {/* LIFECYCLE MODAL */}
      <ConfirmModal
        isOpen={lifecycleModal.isOpen}
        onClose={() =>
          !lifecycleModal.loading &&
          setLifecycleModal({
            isOpen: false,
            item: null,
            type: null,
            loading: false,
          })
        }
        onConfirm={handleLifecycleConfirm}
        title={
          lifecycleModal.type === "deactivate"
            ? "Deactivate Subject"
            : "Reactivate Subject"
        }
        message={
          lifecycleModal.item
            ? lifecycleModal.type === "deactivate"
              ? `Are you sure you want to deactivate "${lifecycleModal.item.name}"? It will no longer be available for new timetable slots, exams or marks entry.`
              : `Are you sure you want to reactivate "${lifecycleModal.item.name}"? This will make the subject available again for teaching, timetable scheduling, and exams.`
            : ""
        }
        type={lifecycleModal.type === "deactivate" ? "warning" : "primary"}
        confirmText={
          lifecycleModal.type === "deactivate"
            ? "Deactivate Subject"
            : "Reactivate Subject"
        }
        cancelText="Cancel"
        isLoading={lifecycleModal.loading}
      />



      {/* STYLES */}

            <style>{`

/* =========================================
   SUBJECT LIST - MOBILE CARD DESIGN
========================================= */

@media (max-width: 1200px) {
  .subject-list-view .standard-table-container {
    width: 100%;
    overflow: visible;
    padding: 0;
  }

  .subject-list-view .standard-table {
    display: block;
    width: 100%;
    min-width: 0 !important;
    table-layout: auto !important;
  }

  .subject-list-view .standard-table thead {
    display: none;
  }

  .subject-list-view .standard-table tbody {
    display: flex;
    flex-direction: column;
    gap: 12px;
    width: 100%;
  }

  /* Card */
  .subject-list-view .standard-table tbody tr {
    display: flex;
    flex-direction: column;
    width: 100%;
    min-width: 0;
    padding: 14px;
    border: 1px solid #e2e8f0;
    border-radius: 14px;
    background: #fff;
    box-shadow: 0 3px 10px rgba(14, 55, 70, 0.05);
  }

  /* General fields */
  .subject-list-view .standard-table tbody td {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    width: 100% !important;
    min-width: 0;
    padding: 7px 0;
    border: none;
    font-size: 12px;
    white-space: normal;
    overflow-wrap: normal;
    word-break: normal;
  }

  /* Field labels */
  .subject-list-view .standard-table tbody td[data-label]::before {
    content: attr(data-label);
    flex: 0 0 76px;
    color: #64748b;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.1px;
  }

  /* Subject name row */
  .subject-list-view .standard-table tbody td:first-child {
    align-items: flex-start;
    justify-content: flex-start;
    padding: 0 0 12px;
    margin-bottom: 6px;
    border-bottom: 1px solid #edf1f5;
  }

  .subject-list-view .standard-table tbody td:first-child::before {
    display: none;
  }

  /* Subject details */
  .subject-list-view .subject-name,
  .subject-list-view .subject-details {
    min-width: 0;
    width: 100%;
  }

  .subject-list-view .subject-title {
    font-size: 13px;
    font-weight: 700;
    line-height: 1.4;
    color: #0e3746;
    overflow-wrap: break-word;
    word-break: normal;
  }

  /* Teacher information */
  .subject-list-view .teacher-info {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    min-width: 0;
    max-width: 65%;
  }

  .subject-list-view .teacher-avatar {
    flex: 0 0 30px;
    width: 30px;
    height: 30px;
  }

  .subject-list-view .teacher-name {
    font-size: 11px;
    font-weight: 600;
    line-height: 1.3;
    overflow-wrap: break-word;
    word-break: normal;
  }

  .subject-list-view .teacher-role {
    font-size: 10px;
    color: #64748b;
  }

  /* Keep badges compact */
  .subject-list-view .semester-badge,
  .subject-list-view .credits-badge {
    flex-shrink: 0;
    white-space: nowrap;
  }

  /* Actions */
  .subject-list-view .standard-table-actions-cell {
    justify-content: flex-end;
    padding: 12px 0 0;
    margin-top: 5px;
    border-top: 1px solid #edf1f5 !important;
  }

  .subject-list-view .standard-table-actions-cell::before {
    display: none;
  }

  .subject-list-view .standard-table-actions-cell > * {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
}
        /* CSS Custom Properties for consistent theming */
        :root {
          --sidebar-primary: #0f3a4a;
          --sidebar-secondary: #0c2d3a;
          --sidebar-accent: #3db5e6;
          --sidebar-accent-light: #4fc3f7;
          --sidebar-text: #e6f2f5;
          --sidebar-hover: rgba(61, 181, 230, 0.15);
          --sidebar-active: rgba(61, 181, 230, 0.2);
          --card-shadow: 0 4px 20px rgba(15, 58, 74, 0.08);
          --card-hover-shadow: 0 8px 30px rgba(15, 58, 74, 0.12);
        }
      /* BREADCRUMBS */
        .course-breadcrumb-wrapper {
          width: 100%;
          margin-top: 20px;
          padding-top: 25px;
        }

        .erp-card {
  background: white;
  border-radius: 16px;
  box-shadow: var(--card-shadow);
  margin-bottom: 1.25rem;
  overflow: hidden;
  animation: fadeIn 0.6s ease;
  border: 1px solid rgba(15, 58, 74, 0.08);
  transition: box-shadow 0.3s ease;
      }

      .erp-card:hover {
        box-shadow: var(--card-hover-shadow);
      }

        .erp-card-header {
  padding: 0.765rem 1.4rem;
  background: linear-gradient(135deg, #f5f8fa 0%, #edf2f6 100%);
  border-bottom: 1px solid rgba(61, 181, 230, 0.18);
  display: flex;
  justify-content: space-between;
  align-items: center;
        }

        .erp-card-header h3 {
          margin: 0;
          font-size: 1.275rem;
          font-weight: 700;
          color: #0f3a4a;
          display: flex;
          align-items: center;
          gap: 0.75rem;
        }

        .erp-card-icon {
          color: #3db5e6;
          font-size: 1.25rem;
        }

        .erp-card-body {
          padding: 1.15rem 1.4rem;
        }
        
        /* FILTERS */
.filter-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr) auto;
  gap: 1.15rem;
  align-items: end;
}

.filter-group {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
  position: relative;
  min-width: 0;
}

.filter-label {
  font-weight: 600;
  color: #0f3a4a;
  font-size: 0.88rem;
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0;
  margin-bottom: 0.1rem;
  white-space: nowrap;
  padding-left: 20px !important;
}
        .filter-icon {
          color: #3db5e6;
          font-size: 1rem;
          flex-shrink: 0;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          line-height: 1;
          position: absolute;
          left: 0px;
        }

        .filter-select-wrapper {
          position: relative;
          width: 100%;
        }

        
.filter-select {
  width: 100%;
  box-sizing: border-box;
  min-height: 50px;
  padding: 0.7rem 1rem;
  padding-right: 2.5rem;
  border: 1.5px solid #dce6ed;
  border-radius: 10px;
  font-size: 0.92rem;
  font-weight: 500;
  color: #2c3e50;
  background: white;
  transition: all 0.25s ease;
  outline: none;
  appearance: none;
}

        .filter-select:hover {
          border-color: #3db5e6;
        }

        .filter-select:focus {
          border-color: #3db5e6;
          box-shadow: 0 0 0 0.25rem rgba(61, 181, 230, 0.15);
        }

        .filter-select:disabled {
          background: #f8f9fa;
          color: #6c757d;
          cursor: not-allowed;
          border-color: #e9ecef;
        }

.filter-select-arrow {
  position: absolute;
  right: 0.9rem;
  top: 50%;
  transform: translateY(-50%);
  color: #3db5e6;
  pointer-events: none;
  font-size: 0.8rem;
  transition: transform 0.25s ease, color 0.25s ease;
  z-index: 1;
}
        .filter-select-wrapper:hover .filter-select-arrow {
          transform: translateY(-50%) scale(1.1);
          color: #0f3a4a;
        }

        .filter-actions {
          display: flex;
          align-items: center;
          justify-content: flex-end;
        }

        /* ADD SUBJECT BUTTON - Enhanced Design */
        .add-subject-btn {
          display: inline-flex;
          align-items: center;
          gap: 0.75rem;
          padding: 0.7rem 1.25rem;
          min-height: 50px;
          background: linear-gradient(135deg, #3db5e6 0%, #0f3a4a 100%);
          color: white;
          border: none;
          border-radius: 10px;
          font-size: 0.9rem;
          font-weight: 700;
          cursor: pointer;
          transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
          box-shadow: 0 4px 15px rgba(61, 181, 230, 0.4);
          position: relative;
          overflow: hidden;
          text-transform: none;
          letter-spacing: 0.3px;
        }

        .add-subject-btn::before {
          content: '';
          position: absolute;
          top: 0;
          left: -100%;
          width: 100%;
          height: 100%;
          background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.2), transparent);
          transition: left 0.5s ease;
        }

        .add-subject-btn:hover::before {
          left: 100%;
        }

        .add-subject-btn:hover {
          transform: translateY(-3px) scale(1.02);
          box-shadow: 0 8px 25px rgba(61, 181, 230, 0.55);
          background: linear-gradient(135deg, #4fc3f7 0%, #0c2d3a 100%);
        }

        .add-subject-btn:active {
          transform: translateY(-1px) scale(1);
          box-shadow: 0 4px 12px rgba(61, 181, 230, 0.35);
        }

        .add-subject-btn .erp-btn-icon {
          font-size: 1.1rem;
          transition: transform 0.3s cubic-bezier(0.4, 0, 0.2, 1);
        }

        .add-subject-btn:hover .erp-btn-icon {
          transform: rotate(90deg) scale(1.1);
        }

        /* Add Subject Button - Large Variant (for empty state) */
        .add-subject-btn.large {
          padding: 1.125rem 2.5rem;
          font-size: 1.1rem;
          border-radius: 14px;
        }
        
        /* HEADER RIGHT SECTION */
        .header-left {
          display: flex;
          align-items: center;
          gap: 1rem;
        }

        .subject-count {
          background: linear-gradient(135deg, rgba(61, 181, 230, 0.15) 0%, rgba(79, 195, 247, 0.1) 100%);
          color: #0f3a4a;
          padding: 0.375rem 1rem;
          border-radius: 20px;
          font-size: 0.875rem;
          font-weight: 700;
          border: 1px solid rgba(61, 181, 230, 0.3);
        }

        .header-right {
          display: flex;
          align-items: center;
          gap: 1rem;
        }

        /* SEARCH BOX */
        .search-box {
          position: relative;
          width: 250px;
          min-width: 380px;
        }

        .search-icon {
          position: absolute;
          left: 1rem;
          top: 50%;
          transform: translateY(-50%);
          color: #3db5e6;
          font-size: 1rem;
          transition: all 0.3s ease;
        }

        .search-box input {
          width: 100%;
          padding: 0.75rem 1rem 0.75rem 2.5rem;
          border: 2px solid #e0e8f0;
          border-radius: 10px;
          font-size: 0.95rem;
          transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
          background: white;
        }

        .search-box input:hover {
          border-color: #3db5e6;
        }

        .search-box input:focus {
          border-color: #3db5e6;
          box-shadow: 0 0 0 0.25rem rgba(61, 181, 230, 0.15);
        }

        .search-box input:focus + .search-icon {
          color: #0f3a4a;
        }
        
        /* TABLE */
        
.table-container {
  overflow-x: auto;
  border-radius: 12px;
  border: 1px solid #e4ebef;
  box-shadow: 0 2px 10px rgba(15, 58, 74, 0.05);
  background: white;
}
  .erp-table thead th:first-child {
  border-top-left-radius: 11px;
}

.erp-table thead th:last-child {
  border-top-right-radius: 11px;
}

.erp-table {
  width: 100%;
  min-width: 0;
  table-layout: fixed;
  border-collapse: separate;
  border-spacing: 0;
}

/* Subject Name */
.erp-table th:nth-child(1),
.erp-table td:nth-child(1) {
  width: 30%;
}

/* Code */
.erp-table th:nth-child(2),
.erp-table td:nth-child(2) {
  width: 13%;
}

/* Semester */
.erp-table th:nth-child(3),
.erp-table td:nth-child(3) {
  width: 10%;
}

/* Credits */
.erp-table th:nth-child(4),
.erp-table td:nth-child(4) {
  width: 8%;
}

/* Teacher */
.erp-table th:nth-child(5),
.erp-table td:nth-child(5) {
  width: 16%;
}

/* Status */
.erp-table th:nth-child(6),
.erp-table td:nth-child(6) {
  width: 9%;
}

/* Actions */
.erp-table th:nth-child(7),
.erp-table td:nth-child(7) {
  width: 14%;
}
        
.erp-table thead {
  background: linear-gradient(135deg, #103f50 0%, #0d3442 100%);
  color: white;
}

        .erp-table thead::after {
          content: '';
          position: absolute;
          bottom: 0;
          left: 0;
          right: 0;
          height: 2px;
          background: linear-gradient(90deg, #3db5e6 0%, transparent 100%);
        }

.erp-table th {
  padding: 0.8rem 0.9rem;
  text-align: left;
  font-weight: 700;
  font-size: 0.78rem;
  letter-spacing: 0.01em;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
  position: relative;
  transition: background 0.2s ease;
}

        .erp-table th:hover {
          background: rgba(61, 181, 230, 0.15);
        }

        .erp-table th::after {
          content: "";
          position: absolute;
          right: 1rem;
          top: 50%;
          transform: translateY(-50%);
          width: 0;
          height: 0;
          border-left: 5px solid transparent;
          border-right: 5px solid transparent;
        }

.erp-table tbody tr {
  border-bottom: 1px solid #edf2f5;
  transition: background 0.2s ease;
}

.erp-table tbody tr:nth-child(even) {
  background: #fbfdfe;
}

.erp-table tbody tr:hover {
  background: rgba(61, 181, 230, 0.055);
}

 .erp-table td {
  padding: 0.75rem 0.9rem;
  color: #2c3e50;
  font-weight: 500;
  font-size: 0.82rem;
  vertical-align: middle;
}
        
.subject-name {
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  width: 100%;
  min-width: 0;
}

.subject-icon {
  width: 34px;
  height: 34px;
  border-radius: 9px;
  background: linear-gradient(135deg, #3db5e6 0%, #0f3a4a 100%);
  display: flex;
  align-items: center;
  justify-content: center;
  color: white;
  flex-shrink: 0;
  font-size: 0.8rem;
  box-shadow: 0 2px 6px rgba(61, 181, 230, 0.25);
}

        .subject-details {
          flex: 1;
          min-width: 0;
        }

.subject-title {
  font-weight: 700;
  color: #123f52;
  font-size: 0.85rem;
  line-height: 1.3;
  margin-bottom: 0.3rem;
}

.subject-meta {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
}

.subject-main-badges {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
}
  .subject-main-badges .course-badge,
.subject-main-badges .dept-badge {
  white-space: nowrap;
}

.subject-type-row {
  display: flex;
  align-items: center;
}
        .course-badge,
.dept-badge {
  font-size: 0.62rem;
  color: #0f3a4a;
  background: rgba(61, 181, 230, 0.1);
  padding: 0.15rem 0.4rem;
  border-radius: 4px;
  font-weight: 700;
  line-height: 1.2;
}

.dept-badge {
  background: rgba(15, 58, 74, 0.07);
  color: #0f3a4a;
}

.subject-type-badge {
  display: inline-flex;
  align-items: center;

  font-size: 0.58rem;
  line-height: 1;
  color: #0f3a4a;

  background: rgba(61, 181, 230, 0.1);
  border: 1px solid rgba(61, 181, 230, 0.16);

  padding: 0.22rem 0.45rem;
  border-radius: 4px;

  font-weight: 800;
  letter-spacing: 0.03em;
  text-transform: uppercase;
}

.subject-code-badge {
  display: inline-flex;
  align-items: center;

  max-width: 100%;

  background: rgba(61, 181, 230, 0.08);
  color: #0f3a4a;

  padding: 0.3rem 0.55rem;
  border-radius: 8px;

  font-weight: 700;
  font-size: 0.72rem;

  border: 1px solid rgba(61, 181, 230, 0.16);

  white-space: normal;
  overflow-wrap: anywhere;
  line-height: 1.25;
}

.semester-badge,
.credits-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;

  background: #f3f7fa;
  padding: 0.35rem 0.55rem;

  border-radius: 7px;

  font-weight: 700;
  font-size: 0.72rem;

  border: 1px solid #e0eaf0;
  white-space: nowrap;
}

        .semester-icon,
        .credits-icon {
          font-size: 0.65rem;
          color: #3db5e6;
        }

.teacher-info {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  min-width: 0;
}

.teacher-avatar {
  width: 30px;
  height: 30px;
  border-radius: 50%;

  background: linear-gradient(135deg, #3db5e6 0%, #0f3a4a 100%);
  color: white;

  display: flex;
  align-items: center;
  justify-content: center;

  font-weight: 700;
  font-size: 0.72rem;

  flex-shrink: 0;
}

.teacher-details {
  min-width: 0;
  flex: 1;
}

.teacher-name {
  font-weight: 700;
  color: #0f3a4a;
  font-size: 0.78rem;
  line-height: 1.25;
}

.teacher-role {
  font-size: 0.68rem;
  color: #77838c;
  line-height: 1.25;
}

        .not-assigned {
          color: #9e9e9e;
          font-style: italic;
        }

.status-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;

  padding: 0.3rem 0.6rem;
  border-radius: 999px;

  font-size: 0.68rem;
  font-weight: 800;
  letter-spacing: 0.02em;

  border: 1px solid;
  white-space: nowrap;
}

        .status-active {
          background: linear-gradient(135deg, rgba(76, 175, 80, 0.15) 0%, rgba(56, 142, 60, 0.1) 100%);
          color: #4CAF50;
          border-color: rgba(76, 175, 80, 0.3);
        }

        .status-inactive {
          background: rgba(158, 158, 158, 0.1);
          color: #9e9e9e;
          border-color: rgba(158, 158, 158, 0.2);
        }
        
.action-cell {
  text-align: center;
  min-width: 0;
}

.action-buttons {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 0.35rem;
}

.action-btn {
  width: 31px;
  height: 31px;
  border-radius: 8px;

  display: flex;
  align-items: center;
  justify-content: center;

  border: none;
  cursor: pointer;

  transition:
    transform 0.2s ease,
    box-shadow 0.2s ease;

  color: white;
  font-size: 0.75rem;

  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.12);
}

        .view-btn {
          background: linear-gradient(135deg, #3db5e6 0%, #0f3a4a 100%);
        }

        .edit-btn {
          background: linear-gradient(135deg, #ffb74d 0%, #f57c00 100%);
        }

        .delete-btn {
          background: linear-gradient(135deg, #ef5350 0%, #c62828 100%);
        }

        .action-btn:hover {
          transform: translateY(-2px);
          box-shadow: 0 4px 10px rgba(0, 0, 0, 0.18);
          filter: brightness(1.05);
        }

        .action-btn:active {
          transform: translateY(-1px) scale(1.02);
        }
        
        /* SKELETON LOADING */
        .skeleton-table {
          display: flex;
          flex-direction: column;
          gap: 1rem;
        }

        .skeleton-row {
          display: grid;
          grid-template-columns: 2fr 1fr 1fr 1fr 2fr 1fr 1fr;
          gap: 1rem;
          padding: 1rem 1.25rem;
          border-bottom: 1px solid #f0f4f8;
        }

        .skeleton-cell {
          height: 24px;
          background: linear-gradient(135deg, #e8eef5 0%, #d0d9e3 100%);
          border-radius: 8px;
          overflow: hidden;
          position: relative;
        }

        .skeleton-cell::after {
          content: "";
          position: absolute;
          top: 0;
          left: -100%;
          width: 100%;
          height: 100%;
          background: linear-gradient(90deg, transparent, rgba(61, 181, 230, 0.2), transparent);
          animation: skeleton-loading 1.5s infinite;
        }

        .skeleton-text.long { width: 80%; }
        .skeleton-text.medium { width: 60%; }
        .skeleton-text.short { width: 40%; }
        .skeleton-badge { width: 50%; height: 20px; }
        .skeleton-actions { display: flex; gap: 0.5rem; }
        .skeleton-action { width: 36px; height: 36px; border-radius: 10px; }

        @keyframes skeleton-loading {
          to { left: 100%; }
        }

        /* EMPTY STATE */
        .empty-state {
          text-align: center;
          padding: 4rem 2rem;
          color: #666;
        }

        .empty-icon {
          width: 90px;
          height: 90px;
          margin: 0 auto 1.5rem;
          background: linear-gradient(135deg, rgba(61, 181, 230, 0.15) 0%, rgba(15, 58, 74, 0.1) 100%);
          border-radius: 24px;
          display: flex;
          align-items: center;
          justify-content: center;
          color: #3db5e6;
          font-size: 2.75rem;
          box-shadow: 0 4px 20px rgba(61, 181, 230, 0.2);
        }

        .empty-state h3 {
          font-size: 1.75rem;
          color: #0f3a4a;
          margin-bottom: 0.75rem;
          font-weight: 700;
        }

        .empty-description {
          font-size: 1.1rem;
          margin-bottom: 1.5rem;
          max-width: 600px;
          margin-left: auto;
          margin-right: auto;
          color: #666;
        }

        /* MODAL */
        .modal-overlay {
          position: fixed;
          top: 0;
          left: 0;
          width: 100%;
          height: 100%;
          background: rgba(15, 58, 74, 0.6);
          backdrop-filter: blur(4px);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 1050;
          animation: fadeIn 0.3s ease;
        }

        .modal-content {
          background: white;
          border-radius: 20px;
          width: 90%;
          max-width: 550px;
          box-shadow: 0 20px 60px rgba(15, 58, 74, 0.4);
          animation: slideUp 0.4s cubic-bezier(0.4, 0, 0.2, 1);
          border: 1px solid rgba(61, 181, 230, 0.2);
        }

        .modal-header {
          padding: 1.5rem;
          border-bottom: 2px solid rgba(61, 181, 230, 0.1);
          display: flex;
          justify-content: space-between;
          align-items: center;
          background: linear-gradient(135deg, #f0f4f8 0%, #e8eef5 100%);
          border-radius: 20px 20px 0 0;
        }

        .modal-header h3 {
          margin: 0;
          font-size: 1.5rem;
          color: #0f3a4a;
          font-weight: 700;
        }

        .modal-close {
          background: none;
          border: none;
          font-size: 1.5rem;
          color: #666;
          cursor: pointer;
          width: 36px;
          height: 36px;
          border-radius: 10px;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
        }

        .modal-close:hover {
          background: rgba(61, 181, 230, 0.1);
          color: #3db5e6;
          transform: rotate(90deg);
        }

        .modal-body {
          padding: 1.75rem;
        }

        .modal-warning {
          display: flex;
          gap: 1rem;
          padding: 1.25rem;
          background: linear-gradient(135deg, rgba(255, 152, 0, 0.1) 0%, rgba(255, 183, 77, 0.08) 100%);
          border-radius: 12px;
          margin-bottom: 1.5rem;
          border-left: 4px solid #ffb74d;
        }

        .warning-icon {
          font-size: 2rem;
          color: #ffb74d;
          flex-shrink: 0;
        }

        .warning-text h4 {
          margin: 0 0 0.5rem 0;
          color: #0f3a4a;
          font-size: 1.25rem;
        }

        .warning-text p {
          margin: 0;
          color: #666;
          line-height: 1.6;
        }

        .subject-preview {
          background: linear-gradient(135deg, #f0f4f8 0%, #e8eef5 100%);
          border-radius: 12px;
          padding: 1.25rem;
          border: 1px solid rgba(61, 181, 230, 0.15);
        }

        .preview-item {
          display: flex;
          justify-content: space-between;
          padding: 0.75rem 0;
          border-bottom: 1px solid rgba(61, 181, 230, 0.1);
        }

        .preview-item:last-child {
          border-bottom: none;
        }

        .preview-label {
          font-weight: 600;
          color: #666;
        }

        .preview-value {
          font-weight: 700;
          color: #0f3a4a;
        }
        
        .modal-footer {
          padding: 1.25rem 1.75rem;
          border-top: 2px solid rgba(61, 181, 230, 0.1);
          display: flex;
          justify-content: flex-end;
          gap: 1rem;
          background: linear-gradient(135deg, #f0f4f8 0%, #e8eef5 100%);
          border-radius: 0 0 20px 20px;
        }


/* Delete modal footer buttons */
.modal-footer .erp-btn {
  min-height: 42px;
  padding: 0.7rem 1.2rem;
  border-radius: 10px;
  border: 1px solid transparent;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.55rem;
  font-family: inherit;
  font-size: 0.9rem;
  font-weight: 600;
  line-height: 1.2;
  cursor: pointer;
  transition:
    background-color 0.2s ease,
    color 0.2s ease,
    box-shadow 0.2s ease,
    transform 0.2s ease;
}

/* Cancel — text-only, like the reference screenshot */
.modal-footer .erp-btn-secondary {
  background: transparent;
  color: #243047;
  border-color: transparent;
  box-shadow: none;
}

.modal-footer .erp-btn-secondary:hover {
  background: #e9eef5;
  color: #0f3a4a;
}

/* Delete Permanently — solid red button */
.modal-footer .erp-btn-danger {
  background: #ef3737;
  color: #ffffff;
  border-color: #ef3737;
  box-shadow: 0 3px 8px rgba(239, 55, 55, 0.18);
}

.modal-footer .erp-btn-danger:hover {
  background: #dc2929;
  border-color: #dc2929;
  box-shadow: 0 5px 12px rgba(239, 55, 55, 0.25);
  transform: translateY(-1px);
}

.modal-footer .erp-btn-danger .erp-btn-icon {
  font-size: 0.95rem;
  flex-shrink: 0;
}

.modal-footer .erp-btn:focus-visible {
  outline: 3px solid rgba(61, 181, 230, 0.45);
  outline-offset: 3px;
}

.modal-footer .erp-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
  transform: none;
  box-shadow: none;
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
          border-radius: 20px;
          box-shadow: 0 8px 30px rgba(15, 58, 74, 0.1);
          margin: 2rem;
          border: 1px solid rgba(61, 181, 230, 0.1);
        }

        .erp-error-icon {
          width: 90px;
          height: 90px;
          border-radius: 50%;
          background: linear-gradient(135deg, rgba(239, 83, 80, 0.15) 0%, rgba(198, 40, 40, 0.1) 100%);
          display: flex;
          align-items: center;
          justify-content: center;
          margin-bottom: 1.5rem;
          color: #ef5350;
          font-size: 3rem;
          box-shadow: 0 4px 20px rgba(239, 83, 80, 0.2);
        }

        .erp-error-container h3 {
          font-size: 1.8rem;
          color: #0f3a4a;
          margin-bottom: 1rem;
          font-weight: 700;
        }

        .erp-error-container p {
          color: #666;
          font-size: 1.1rem;
          max-width: 600px;
          margin-bottom: 1.5rem;
          line-height: 1.6;
        }

        /* LOADING CONTAINER */
        .erp-loading-container {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          min-height: 60vh;
          gap: 2rem;
        }

        .erp-loading-spinner {
          position: relative;
          width: 70px;
          height: 70px;
        }

        .spinner-ring {
          position: absolute;
          width: 100%;
          height: 100%;
          border-radius: 50%;
          border: 4px solid transparent;
          border-top-color: #3db5e6;
          animation: spin 1s linear infinite;
        }

        .spinner-ring:nth-child(2) {
          border-top-color: #0f3a4a;
          animation-delay: 0.1s;
        }

        .spinner-ring:nth-child(3) {
          border-top-color: rgba(61, 181, 230, 0.5);
          animation-delay: 0.2s;
        }

        .erp-loading-text {
          font-size: 1.25rem;
          font-weight: 600;
          color: #0f3a4a;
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

        @keyframes slideUp {
          from { opacity: 0; transform: translateY(30px); }
          to { opacity: 1; transform: translateY(0); }
        }

        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }

        .animate-fade-in {
          animation: fadeIn 0.6s cubic-bezier(0.4, 0, 0.2, 1);
        }
        
       /* =========================================================
   RESPONSIVE DESIGN
   Desktop remains unchanged
   ========================================================= */


/* =========================================================
   TABLET
   769px - 1024px
   ========================================================= */

@media (min-width: 769px) and (max-width: 1024px) {

  /* Page spacing */
  .erp-page {
    padding-left: 1rem;
    padding-right: 1rem;
    overflow-x: hidden;
  }


  /* ---------------- Breadcrumb ---------------- */

  .course-breadcrumb-wrapper {
    width: 100%;
    overflow: hidden;
    margin-top: 15px;
    padding-top: 15px;
  }

  .course-breadcrumb-wrapper > * {
    max-width: 100%;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .course-breadcrumb-wrapper > *::-webkit-scrollbar {
    display: none;
  }


  /* ---------------- Header ---------------- */

  .erp-page-header {
    padding: 1.25rem 1.4rem;

    display: flex;
    flex-direction: row;

    align-items: center;
    justify-content: space-between;

    gap: 1rem;

    border-radius: 14px;
  }

  .erp-header-content {
    min-width: 0;
    gap: 0.9rem;
  }

  .erp-header-icon {
    width: 50px;
    height: 50px;

    min-width: 50px;

    font-size: 1.45rem;
    border-radius: 12px;
  }

  .erp-header-text {
    min-width: 0;
  }

  .erp-page-title {
    font-size: 1.45rem;
    line-height: 1.2;
  }

  .erp-page-subtitle {
    font-size: 0.85rem;
    line-height: 1.4;
  }

  .erp-header-actions {
    flex-shrink: 0;
    width: auto;
  }

  .erp-header-actions .erp-btn {
    width: auto;
    min-width: 160px;

    padding: 0.65rem 1rem;

    font-size: 0.82rem;

    justify-content: center;
  }


  /* ---------------- Filter Card ---------------- */

  .erp-card {
    margin-bottom: 1.15rem;
    border-radius: 14px;
  }

  .erp-card-header {
    padding: 1.15rem 1.35rem;
  }

  .erp-card-header h3 {
    font-size: 1.15rem;
  }

  .erp-card-body {
    padding: 1.25rem;
  }


  /* Two-column filters on tablet */

  .filter-grid {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);

    gap: 1rem;

    align-items: end;
  }

  .filter-group {
    min-width: 0;
  }

  .filter-label {
    font-size: 0.85rem;
  }

  .filter-select {
    width: 100%;
    box-sizing: border-box;

    padding: 0.75rem 1rem;

    font-size: 0.9rem;
  }

  .filter-actions {
    grid-column: 1 / -1;

    width: 100%;

    display: flex;
    justify-content: flex-end;

    margin-top: 0.15rem;
  }

  .add-subject-btn {
    width: auto;

    padding: 0.7rem 1.3rem;

    font-size: 0.85rem;
  }


  /* ---------------- Subjects Header ---------------- */

  .erp-card-header .header-left {
    min-width: 0;
    flex-wrap: wrap;
  }

  .erp-card-header .header-left h3 {
    min-width: 0;

    font-size: 1.1rem;
  }

  .subject-count {
    font-size: 0.75rem;
    padding: 0.3rem 0.7rem;
  }

  .header-right {
    flex-shrink: 0;
  }

  .search-box {
    min-width: 220px;
  }

  .search-box input {
    padding: 0.65rem 0.8rem 0.65rem 2.25rem;
    font-size: 0.82rem;
  }


  /* ---------------- Table ---------------- */

  .table-container {
    width: 100%;
    overflow-x: auto;

    -webkit-overflow-scrolling: touch;
  }

  .erp-table {
    min-width: 850px;
  }

  .erp-table th,
  .erp-table td {
    padding: 0.8rem 1rem;
  }

  .action-buttons {
    flex-direction: row;
    justify-content: center;
    gap: 0.4rem;
  }

  .action-btn {
    width: 34px;
    height: 34px;

    margin-bottom: 0;

    flex-shrink: 0;
  }
}


/* =========================================================
   MOBILE
   0px - 768px
   ========================================================= */

@media (max-width: 768px) {

  .erp-page {
    padding-left: 0.7rem;
    padding-right: 0.7rem;

    overflow-x: hidden;
  }


  /* ---------------- Breadcrumb ---------------- */

  .course-breadcrumb-wrapper {
    width: 100%;

    margin-top: 10px;
    padding-top: 10px;

    overflow: hidden;
  }

  .course-breadcrumb-wrapper > * {
    width: 100%;
    max-width: 100%;

    overflow-x: auto;

    scrollbar-width: none;
  }

  .course-breadcrumb-wrapper > *::-webkit-scrollbar {
    display: none;
  }


  /* ---------------- Header ---------------- */

  .erp-page-header {
    padding: 1rem;

    flex-direction: column;

    align-items: center;

    gap: 0.85rem;

    margin-bottom: 1rem;

    border-radius: 14px;

    text-align: center;
  }

  .erp-header-content {
    width: 100%;

    flex-direction: column;

    align-items: center;

    gap: 0.55rem;

    text-align: center;
  }

  .erp-header-icon {
    width: 52px;
    height: 52px;

    min-width: 52px;

    font-size: 1.35rem;

    border-radius: 12px;
  }

  .erp-header-text {
    width: 100%;
  }

  .erp-page-title {
    font-size: 1.4rem;

    line-height: 1.2;

    word-break: normal;
  }

  .erp-page-subtitle {
    margin-top: 0.35rem;

    font-size: 0.78rem;

    line-height: 1.45;
  }

  .erp-header-actions {
    width: 100%;

    margin-top: 0.15rem;
  }

  .erp-header-actions .erp-btn {
    width: 100%;

    min-height: 42px;

    padding: 0.65rem 1rem;

    font-size: 0.8rem;

    justify-content: center;
  }


  /* ---------------- Cards ---------------- */

  .erp-card {
    margin-bottom: 0.9rem;

    border-radius: 12px;
  }

  .erp-card-header {
    padding: 0.9rem 1rem;

    flex-direction: column;

    align-items: stretch;

    gap: 0.7rem;
  }

  .erp-card-header h3 {
    font-size: 1.05rem;

    gap: 0.55rem;
  }

  .erp-card-body {
    padding: 1rem;
  }


  /* ---------------- Filter ---------------- */

  .filter-grid {
    display: grid;

    grid-template-columns: 1fr;

    gap: 0.9rem;

    align-items: stretch;
  }

  .filter-group {
    width: 100%;
  }

  .filter-label {
    font-size: 0.82rem;

    gap: 0.5rem;

    padding-left: 20px !important;
  }

  .filter-select {
    width: 100%;
    box-sizing: border-box;

    min-height: 44px;

    padding: 0.65rem 0.85rem;

    padding-right: 2.5rem;

    font-size: 0.82rem;

    border-radius: 9px;
  }

  .filter-select-arrow {
    right: 0.8rem;

    font-size: 0.75rem;
  }


  /* Add Subject */

  .filter-actions {
    width: 100%;

    display: flex;

    justify-content: stretch;

    margin-top: 0.1rem;
  }

  .add-subject-btn {
    width: 100%;

    min-height: 42px;

    padding: 0.65rem 1rem;

    font-size: 0.8rem;

    border-radius: 10px;

    justify-content: center;
  }


  /* ---------------- Subject List Header ---------------- */

  .erp-card-header .header-left {
    width: 100%;

    display: flex;

    align-items: center;

    justify-content: space-between;

    gap: 0.5rem;

    flex-wrap: nowrap;
  }

  .erp-card-header .header-left h3 {
    min-width: 0;

    font-size: 0.95rem;

    line-height: 1.3;
  }

  .subject-count {
    flex-shrink: 0;

    padding: 0.25rem 0.55rem;

    font-size: 0.68rem;
  }


  /* Search */

  .header-right {
    width: 100%;
  }

  .search-box {
    width: 100%;

    min-width: 0;
  }

  .search-box input {
    width: 100%;
    box-sizing: border-box;

    min-height: 40px;

    padding: 0.6rem 0.75rem 0.6rem 2.2rem;

    font-size: 0.78rem;

    border-radius: 9px;
  }

  .search-icon {
    left: 0.8rem;

    font-size: 0.85rem;
  }


  /* ---------------- Table ---------------- */

  .table-container {
    width: 100%;

    overflow-x: auto;

    -webkit-overflow-scrolling: touch;

    border-radius: 9px;
  }

  .erp-table {
    min-width: 700px;
  }

  .erp-table th {
    padding: 0.7rem 0.8rem;

    font-size: 0.75rem;
  }

  .erp-table td {
    padding: 0.7rem 0.8rem;

    font-size: 0.75rem;
  }


  /* Keep action buttons horizontal */

  .action-buttons {
    flex-direction: row;

    justify-content: center;

    align-items: center;

    gap: 0.35rem;
  }

  .action-btn {
    width: 32px;
    height: 32px;

    min-width: 32px;

    margin-bottom: 0;

    font-size: 0.75rem;
  }


  /* ---------------- Subject Details ---------------- */

  .subject-name {
    gap: 0.65rem;
  }

  .subject-icon {
    width: 34px;
    height: 34px;

    min-width: 34px;

    border-radius: 8px;
  }

  .subject-title {
    font-size: 0.78rem;
  }

  .course-badge,
  .dept-badge {
    font-size: 0.62rem;

    padding: 0.1rem 0.35rem;
  }

  .subject-code-badge {
    padding: 0.3rem 0.6rem;

    font-size: 0.7rem;
  }

  .semester-badge,
  .credits-badge {
    padding: 0.3rem 0.6rem;

    font-size: 0.7rem;
  }

  .teacher-info {
    gap: 0.5rem;
  }

  .teacher-avatar {
    width: 30px;
    height: 30px;

    min-width: 30px;

    font-size: 0.75rem;
  }

  .teacher-name {
    font-size: 0.75rem;
  }

  .teacher-role {
    font-size: 0.68rem;
  }

  .status-badge {
    padding: 0.3rem 0.6rem;

    font-size: 0.68rem;
  }


  /* ---------------- Empty State ---------------- */

  .empty-state {
    padding: 2.5rem 1rem;
  }

  .empty-icon {
    width: 70px;
    height: 70px;

    margin-bottom: 1rem;

    font-size: 2rem;
  }

  .empty-state h3 {
    font-size: 1.25rem;
  }

  .empty-description {
    font-size: 0.85rem;

    line-height: 1.5;
  }


  /* ---------------- Modal ---------------- */

  .modal-content {
    width: calc(100% - 1.5rem);

    max-width: none;

    margin: 0.75rem;

    border-radius: 14px;
  }

  .modal-header {
    padding: 1rem;

    border-radius: 14px 14px 0 0;
  }

  .modal-header h3 {
    font-size: 1.1rem;
  }

  .modal-body {
    padding: 1rem;
  }

  .modal-warning {
    padding: 0.9rem;

    gap: 0.7rem;
  }

  .warning-icon {
    font-size: 1.5rem;
  }

  .warning-text h4 {
    font-size: 0.95rem;
  }

  .warning-text p {
    font-size: 0.75rem;

    line-height: 1.5;
  }

  .subject-preview {
    padding: 0.9rem;
  }

  .preview-item {
    gap: 0.75rem;

    flex-wrap: wrap;

    padding: 0.6rem 0;
  }

  .preview-label,
  .preview-value {
    font-size: 0.75rem;
  }

  .modal-footer {
    padding: 0.9rem;

    gap: 0.6rem;

    flex-direction: column;
  }

  .modal-footer .erp-btn {
    width: 100%;

    justify-content: center;
  }
}


/* =========================================================
   SMALL MOBILE
   0px - 480px
   ========================================================= */

@media (max-width: 480px) {

  .erp-page {
    padding-left: 0.5rem;
    padding-right: 0.5rem;
  }


  /* Header */

  .erp-page-header {
    padding: 0.85rem;

    border-radius: 12px;
  }

  .erp-header-icon {
    width: 46px;
    height: 46px;

    min-width: 46px;

    font-size: 1.15rem;
  }

  .erp-page-title {
    font-size: 1.2rem;
  }

  .erp-page-subtitle {
    font-size: 0.7rem;
  }


  /* Cards */

  .erp-card {
    border-radius: 10px;
  }

  .erp-card-header {
    padding: 0.75rem 0.8rem;
  }

  .erp-card-header h3 {
    font-size: 0.92rem;
  }

  .erp-card-body {
    padding: 0.8rem;
  }


  /* Filter */

  .filter-grid {
    gap: 0.75rem;
  }

  .filter-label {
    font-size: 0.75rem;
  }

  .filter-select {
    min-height: 42px;

    font-size: 0.75rem;
  }

  .add-subject-btn {
    min-height: 40px;

    font-size: 0.75rem;
  }


  /* Subject header */

  .erp-card-header .header-left h3 {
    font-size: 0.85rem;
  }

  .subject-count {
    font-size: 0.62rem;

    padding: 0.22rem 0.45rem;
  }


  /* Table */

  .erp-table {
    min-width: 650px;
  }

  .erp-table th,
  .erp-table td {
    padding: 0.6rem 0.7rem;
  }

  .erp-table th {
    font-size: 0.7rem;
  }

  .erp-table td {
    font-size: 0.7rem;
  }


  /* Empty state */

  .empty-state {
    padding: 2rem 0.75rem;
  }

  .empty-state h3 {
    font-size: 1.1rem;
  }

  .empty-description {
    font-size: 0.75rem;
  }
}

/* =========================================================
   MOBILE / TABLET JITTER FIX
   Disable hover transforms on touch-sized screens
   ========================================================= */

@media (max-width: 1024px) {

  .erp-card,
  .erp-table tbody tr {
    transition: none !important;
  }

  .erp-card:hover {
    transform: none !important;
    box-shadow: var(--card-shadow) !important;
  }

  .erp-table tbody tr:hover {
    transform: none !important;
    box-shadow: none !important;
    background: inherit !important;
  }

  /* Prevent entrance animations from causing visual jumps */
  .animate-fade-in {
    animation: none !important;
  }

  .erp-page-header {
    animation: none !important;
  }
}
      `}</style>

    </div>

  );

}



/* CUSTOM ICONS */

const FaTimes = ({ size = 20, color = "#666" }) => (

  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2">

    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />

  </svg>

);



const FaSyncAlt = ({ size = 16, color = "#3db5e6" }) => (

  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2">

    <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />

  </svg>

);