/**
 * Create Exception Page
 * Standalone page for creating timetable exceptions (holidays, cancellations, etc.)
 */
import { useContext, useEffect, useState } from "react";
import {
  useNavigate,
  useSearchParams,
  Navigate,
} from "react-router-dom";
import { AuthContext } from "../../../../auth/AuthContext";
import api from "../../../../api/axios";
import Loading from "../../../../components/Loading";
import Breadcrumb from "../../../../components/Breadcrumb";
import PageHeader from "../../../../components/PageHeader";
import ApiError from "../../../../components/ApiError";
import { logger } from "../../../../utils/logger";
import SearchableSelect from "../../../../components/SearchableSelect";
import { filterEligibleSubstituteTeachers } from "../../../../utils/substituteEligibility.util";
import { toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import PageHero from "../../../../components/common/PageHero";
import {
  FaCalendarAlt,
  FaSave,
  FaTimes,
  FaInfoCircle,
  FaUpload,
  FaChevronDown,
  FaExclamationTriangle,
  FaArrowLeft,
  FaDoorOpen,
  FaUser,
} from "react-icons/fa";
import { motion } from "framer-motion";

// Exception type display names
const EXCEPTION_TYPES = {
  CANCELLED: "Cancel a class",
  EXTRA: "Extra class",
  RESCHEDULED: "Reschedule",
  ROOM_CHANGE: "Change room",
  TEACHER_CHANGE: "Change teacher",
  HOLIDAY: "Holiday",
  EXAM: "Exam",
  SPECIAL_EVENT: "Special event",
};

const AUTHORITY_ONLY_TYPES = new Set(["HOLIDAY", "EXAM", "SPECIAL_EVENT"]);
const AUTHORITY_ROLES = new Set(["HOD", "COLLEGE_ADMIN", "PRINCIPAL"]);

const MotionDiv = motion.div;
const MotionButton = motion.button;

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

export default function CreateException() {
  const { user } = useContext(AuthContext);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [timetables, setTimetables] = useState([]);
  const [selectedTimetable, setSelectedTimetable] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [submitError, setSubmitError] = useState("");

  // Slot / Day-range selection state for Teacher exceptions
  const [cancellationScope, setCancellationScope] = useState("SPECIFIC_CLASSES"); // SPECIFIC_CLASSES | ENTIRE_DAYS
  const [holidayScope, setHolidayScope] = useState(() =>
    ["COLLEGE_ADMIN", "PRINCIPAL"].includes(user?.role)
      ? "ALL_TIMETABLES"
      : "SINGLE_TIMETABLE",
  ); // ALL_TIMETABLES | SINGLE_TIMETABLE
  const [endDate, setEndDate] = useState("");
  const [scheduledSlots, setScheduledSlots] = useState([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedSlotKeys, setSelectedSlotKeys] = useState([]);
  const [selectedSlotTeacherId, setSelectedSlotTeacherId] = useState("");
  const [selectedExtraTeacherLabel, setSelectedExtraTeacherLabel] = useState("");
  const [myTeacherProfile, setMyTeacherProfile] = useState(null);

  // Get timetableId from URL params
  const timetableIdParam = searchParams.get("timetableId");

  const isAuthority = AUTHORITY_ROLES.has(user?.role);
  const isAdminOrPrincipal = ["COLLEGE_ADMIN", "PRINCIPAL"].includes(user?.role);

  const [formData, setFormData] = useState(() => ({
    exceptionDate: "",
    type: ["COLLEGE_ADMIN", "PRINCIPAL"].includes(user?.role)
      ? "HOLIDAY"
      : user?.role === "HOD"
        ? ""
        : "CANCELLED",
    reason: "",
    rescheduledTo: "",
    newRoom: "",
    substituteTeacher: "",
    extraSlot: {
      startTime: "",
      endTime: "",
      subject_id: "",
      teacher_id: "",
      room: "",
    },
  }));

  const SLOT_SCOPED_TYPES = new Set([
    "CANCELLED",
    "ROOM_CHANGE",
    "TEACHER_CHANGE",
    "RESCHEDULED",
  ]);
  const isSlotScopedType = SLOT_SCOPED_TYPES.has(formData.type);
  const isCancelledType = formData.type === "CANCELLED";
  const isHolidayType = formData.type === "HOLIDAY";
  const isHolidayAllTimetables =
    isAuthority && isHolidayType && holidayScope === "ALL_TIMETABLES";

  const availableExceptionTypes = Object.entries(EXCEPTION_TYPES).filter(
    ([key]) => isAuthority || !AUTHORITY_ONLY_TYPES.has(key),
  );

  // Fetch timetables (PUBLISHED only; preserve test fixtures without status)
  const fetchTimetables = async () => {
    try {
      const res = await api.get("/timetable");
      const rawList = res.data.timetables || [];
      const timetablesList = rawList.filter(
        (t) => !t.status || t.status === "PUBLISHED",
      );
      setTimetables(timetablesList);

      // If timetableId is in URL, select it
      if (timetableIdParam) {
        const tt = timetablesList.find((t) => t._id === timetableIdParam);
        if (tt) {
          setSelectedTimetable(tt);
        } else if (timetablesList.length > 0) {
          setSelectedTimetable(timetablesList[0]);
        } else {
          setSelectedTimetable(null);
        }
      } else if (timetablesList.length > 0) {
        setSelectedTimetable(timetablesList[0]);
      } else {
        setSelectedTimetable(null);
      }
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      const backendMessage = err.response?.data?.message;

      logger.error("CreateException: Failed to fetch timetables", {
        statusCode,
        errorCode,
        backendMessage,
        page: "CreateException",
        role: user?.role,
      });

      setLoadError({
        message: backendMessage || "Failed to load timetables",
        statusCode,
        errorCode,
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTimetables();
  }, [timetableIdParam]);

  useEffect(() => {
    if (user?.role !== "TEACHER") return;
    let active = true;
    api
      .get("/teachers/my-profile")
      .then((res) => {
        if (!active) return;
        const profile = res.data?.teacher || res.data?.data?.teacher || res.data;
        if (profile?._id) {
          setMyTeacherProfile(profile);
          setFormData((prev) => ({
            ...prev,
            extraSlot: {
              ...prev.extraSlot,
              teacher_id: profile._id,
            },
          }));
        }
      })
      .catch(() => {
        // Optional helper fetch; backend also enforces self-assignment for EXTRA
      });
    return () => {
      active = false;
    };
  }, [user?.role]);

  // Fetch teacher's scheduled slots when date(s) or type change for slot-scoped types
  useEffect(() => {
    const startDate = formData.exceptionDate;
    if (!isSlotScopedType || !startDate || isAdminOrPrincipal) {
      setScheduledSlots([]);
      setSelectedSlotKeys([]);
      return;
    }

    const effectiveEndDate =
      isCancelledType && endDate && endDate >= startDate ? endDate : startDate;

    let active = true;
    const loadMySlots = async () => {
      setLoadingSlots(true);
      try {
        const params = {
          startDate,
          endDate: effectiveEndDate,
        };
        if (!isCancelledType && selectedTimetable?._id) {
          params.timetableId = selectedTimetable._id;
        } else if (isCancelledType && selectedTimetable?._id && timetableIdParam) {
          params.timetableId = selectedTimetable._id;
        }
        if (user?.role === "HOD" && selectedSlotTeacherId) {
          params.teacherId = selectedSlotTeacherId;
        }
        const res = await api.get("/timetable/my-slots", { params });
        if (!active) return;
        const list = res.data?.slots || res.data?.data?.slots || [];
        setScheduledSlots(list);

        if (
          isCancelledType &&
          cancellationScope === "ENTIRE_DAYS" &&
          (user?.role !== "HOD" || selectedSlotTeacherId)
        ) {
          setSelectedSlotKeys(
            list
              .filter((s) => !s.existingException)
              .map((s) => `${s.date}__${s.slot_id}`),
          );
        } else {
          setSelectedSlotKeys((prev) =>
            prev.filter((key) =>
              list.some(
                (s) => `${s.date}__${s.slot_id}` === key && !s.existingException,
              ),
            ),
          );
        }
      } catch (err) {
        if (!active) return;
        logger.error("CreateException: Failed to load teacher slots", {
          statusCode: err.response?.status,
          errorCode: err.response?.data?.code,
        });
        setScheduledSlots([]);
      } finally {
        if (active) setLoadingSlots(false);
      }
    };

    loadMySlots();
    return () => {
      active = false;
    };
  }, [
    formData.exceptionDate,
    formData.type,
    endDate,
    cancellationScope,
    selectedTimetable?._id,
    selectedSlotTeacherId,
    isSlotScopedType,
    isCancelledType,
    timetableIdParam,
    user?.role,
  ]);

const fetchSubjectsForSearch = async (query) => {
     if (!selectedTimetable) return [];
     try {
       const courseId =
         selectedTimetable.course_id?._id || selectedTimetable.course_id;
       const params = {};
       if (selectedTimetable.semester) {
         params.semester = selectedTimetable.semester;
       }
       const res = await api.get(`/subjects/course/${courseId}`, { params });
       const rawList = Array.isArray(res.data)
         ? res.data
         : res.data?.subjects || res.data?.data?.subjects || [];
       const q = (query || "").trim().toLowerCase();
       const filtered = q
         ? rawList.filter((s) =>
             `${s.code || ""} ${s.name || ""} ${s.teacher_id?.name || ""}`
               .toLowerCase()
               .includes(q),
           )
         : rawList;
       return filtered.map((s) => {
         const teacherId = s.teacher_id?._id || s.teacher_id || "";
         const teacherName = s.teacher_id?.name || "";
         return {
           value: s._id,
           label: teacherName
             ? `${s.code} - ${s.name} (${teacherName})`
             : `${s.code} - ${s.name}`,
           teacherId,
           teacherName,
         };
       });
      } catch (err) {
        logger.error("CreateException: Failed to fetch subjects", {
          statusCode: err.response?.status,
          errorCode: err.response?.data?.code,
          backendMessage: err.response?.data?.message,
          page: "CreateException",
          role: user?.role,
        });
        return [];
      }
   };

const fetchDepartmentTeachers = async (query) => {
     try {
       const deptId =
         selectedTimetable?.department_id?._id ||
         selectedTimetable?.department_id ||
         timetables[0]?.department_id?._id ||
         timetables[0]?.department_id ||
         user?.department_id;
       const url = deptId ? `/teachers/department/${deptId}` : "/teachers";
       const res = await api.get(url);
       const rawList = Array.isArray(res.data)
         ? res.data
         : res.data?.teachers || res.data?.data?.teachers || [];
       const q = (query || "").trim().toLowerCase();
       return q
         ? rawList.filter((t) =>
             `${t.name || ""} ${t.employeeId || ""} ${t.designation || ""}`
               .toLowerCase()
               .includes(q),
           )
         : rawList;
     } catch {
       return [];
     }
   };

const formatTeacherOptions = (list) =>
  list.map((t) => ({
    value: t._id,
    label: t.employeeId
      ? `${t.name} (${t.employeeId})`
      : t.designation
        ? `${t.name} (${t.designation})`
        : t.name,
    keywords: `${t.name || ""} ${t.employeeId || ""}`.trim(),
  }));

const fetchTeachersForSearch = async (query) => {
  const list = await fetchDepartmentTeachers(query);
  return formatTeacherOptions(list);
};

const fetchSubstituteTeachersForSearch = async (query) => {
  const list = await fetchDepartmentTeachers(query);
  const selectedSlotsList = selectedSlotKeys
    .map((key) =>
      scheduledSlots.find((s) => `${s.date}__${s.slot_id}` === key),
    )
    .filter(Boolean);
  const firstSelectedSlot = selectedSlotsList[0] || null;
  const courseId =
    selectedTimetable?.course_id?._id ||
    selectedTimetable?.course_id ||
    firstSelectedSlot?.subject?.course_id?._id ||
    firstSelectedSlot?.subject?.course_id ||
    null;
  const origTeacherIds = selectedSlotsList
    .map((s) => s?.teacher?._id || s?.teacher)
    .filter(Boolean);
  const eligible = filterEligibleSubstituteTeachers(
    list,
    courseId,
    origTeacherIds,
  );
  return formatTeacherOptions(eligible);
};

  // Handle form submit
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;

    if (!formData.type) {
      toast.error("Please select what you need");
      return;
    }

    if (!formData.exceptionDate) {
      toast.error("Please select a date");
      return;
    }

    if (
      (isHolidayAllTimetables || (isCancelledType && cancellationScope === "ENTIRE_DAYS")) &&
      endDate &&
      endDate < formData.exceptionDate
    ) {
      toast.error("End date cannot be before start date");
      return;
    }

    if (!formData.reason.trim()) {
      toast.error("Please enter a reason");
      return;
    }

    if (!isAuthority && AUTHORITY_ONLY_TYPES.has(formData.type)) {
      toast.error("Only HOD, Principal, or College Admin can declare Holiday, Exam, or Special Event exceptions");
      return;
    }

    if (isSlotScopedType) {
      if (selectedSlotKeys.length === 0) {
        toast.error(
          isCancelledType
            ? "Please select at least one scheduled class to cancel"
            : "Please select the scheduled class for this exception",
        );
        return;
      }
    } else if (!isHolidayAllTimetables && !selectedTimetable) {
      toast.error("Please select a timetable");
      return;
    }

    // Validate type-specific fields
    if (formData.type === "EXTRA") {
      const effectiveExtraTeacherId =
        !isAuthority && myTeacherProfile?._id
          ? myTeacherProfile._id
          : formData.extraSlot.teacher_id;
      if (
        !formData.extraSlot.startTime ||
        !formData.extraSlot.endTime ||
        !formData.extraSlot.subject_id ||
        (!effectiveExtraTeacherId && isAuthority)
      ) {
        toast.error("Please fill in all extra slot details");
        return;
      }
      if (formData.extraSlot.startTime >= formData.extraSlot.endTime) {
        toast.error("Start time must be before end time");
        return;
      }
    }

    if (formData.type === "RESCHEDULED" && !formData.rescheduledTo) {
      toast.error("Please select a rescheduled date");
      return;
    }

    if (formData.type === "ROOM_CHANGE" && !formData.newRoom?.trim()) {
      toast.error("Please enter a new room");
      return;
    }

    if (formData.type === "TEACHER_CHANGE" && !formData.substituteTeacher) {
      toast.error("Please select a substitute teacher");
      return;
    }

    setSubmitting(true);
    setSubmitError("");
    let isRedirecting = false;

    try {
      if (isSlotScopedType) {
        const selectedSlots = scheduledSlots.filter((s) =>
          selectedSlotKeys.includes(`${s.date}__${s.slot_id}`),
        );

        if (selectedSlots.length === 1) {
          const target = selectedSlots[0];
          const payload = {
            slot_id: target.slot_id,
            exceptionDate: target.date,
            type: formData.type,
            reason: formData.reason,
          };
          if (formData.type === "RESCHEDULED") payload.rescheduledTo = formData.rescheduledTo;
          if (formData.type === "ROOM_CHANGE") payload.newRoom = formData.newRoom;
          if (formData.type === "TEACHER_CHANGE") payload.substituteTeacher = formData.substituteTeacher;

          await api.post(`/timetable/${target.timetable_id}/exceptions`, payload);
        } else {
          // Group selected slots by timetable_id and submit bulk exceptions with shared requestGroupId
          const requestGroupId = `grp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          const byTimetable = new Map();
          selectedSlots.forEach((s) => {
            const ttId = String(s.timetable_id);
            if (!byTimetable.has(ttId)) byTimetable.set(ttId, []);
            const item = {
              slot_id: s.slot_id,
              exceptionDate: s.date,
              type: formData.type,
              reason: formData.reason,
              requestGroupId,
            };
            if (formData.type === "RESCHEDULED") item.rescheduledTo = formData.rescheduledTo;
            if (formData.type === "ROOM_CHANGE") item.newRoom = formData.newRoom;
            if (formData.type === "TEACHER_CHANGE") item.substituteTeacher = formData.substituteTeacher;
            byTimetable.get(ttId).push(item);
          });

          let totalSuccess = 0;
          let totalFailed = 0;
          const failureReasons = [];

          for (const [ttId, exceptions] of byTimetable.entries()) {
            const res = await api.post(`/timetable/${ttId}/exceptions/bulk`, {
              requestGroupId,
              exceptions,
            });
            const data = res.data?.data || res.data || {};
            totalSuccess += data.successCount ?? exceptions.length;
            totalFailed += data.failedCount ?? 0;
            if (Array.isArray(data.failures)) {
              data.failures.forEach((f) => {
                if (f?.error) failureReasons.push(f.error);
              });
            }
          }

          if (totalSuccess === 0) {
            setSubmitError(
              failureReasons[0] || "Failed to submit the selected class exceptions.",
            );
            setSubmitting(false);
            return;
          }

          if (totalFailed > 0) {
            toast.warning(
              `${totalSuccess} class exception(s) submitted; ${totalFailed} skipped (${failureReasons[0] || "duplicate/conflict"}).`,
            );
          }
        }
      } else if (isHolidayAllTimetables) {
        await api.post("/timetable/exceptions/holiday", {
          exceptionDate: formData.exceptionDate,
          ...(endDate ? { endDate } : {}),
          reason: formData.reason,
        });
      } else {
        const payload = {
          exceptionDate: formData.exceptionDate,
          type: formData.type,
          reason: formData.reason,
        };

        if (formData.type === "EXTRA") {
          payload.extraSlot = {
            ...formData.extraSlot,
            ...(!isAuthority && myTeacherProfile?._id
              ? { teacher_id: myTeacherProfile._id }
              : {}),
          };
        }

        await api.post(
          `/timetable/${selectedTimetable._id}/exceptions`,
          payload,
        );
      }

      toast.success(
        isAuthority
          ? "Exception approved and applied to timetable"
          : "Exception request submitted for approval",
        {
          position: "top-right",
          autoClose: 3000,
        },
      );

      // Navigate back to exception management
      isRedirecting = true;
      setTimeout(() => {
        navigate("/timetable/exceptions", {
          state: { refresh: true },
        });
      }, 1000);
    } catch (err) {
      const statusCode = err.response?.status;
      const errorCode = err.response?.data?.code;
      const backendMessage = err.response?.data?.message;

      logger.error("CreateException: Failed to submit exception request", {
        statusCode,
        errorCode,
        backendMessage,
        page: "CreateException",
        role: user?.role,
      });

      const isAuthError =
        statusCode === 401 || (errorCode && AUTH_ERROR_CODES.has(errorCode));

      if (isAuthError) {
        setLoadError({
          message: backendMessage || "Your session has expired",
          statusCode,
          errorCode,
        });
        return;
      }

      setSubmitError(
        backendMessage || "Failed to submit the exception request. Please try again.",
      );
    } finally {
      if (!isRedirecting) {
        setSubmitting(false);
      }
    }
  };

  // Handle cancel
  const handleCancel = () => {
    navigate("/timetable/exceptions");
  };

  const handleTypeChange = (nextType) => {
    setFormData((prev) => ({
      ...prev,
      type: nextType,
      exceptionDate: "",
      rescheduledTo: "",
      newRoom: "",
      substituteTeacher: "",
      extraSlot: {
        startTime: "",
        endTime: "",
        subject_id: "",
        teacher_id:
          user?.role === "TEACHER" && myTeacherProfile?._id
            ? myTeacherProfile._id
            : "",
        room: "",
      },
    }));
    setEndDate("");
    setScheduledSlots([]);
    setSelectedSlotKeys([]);
    setSelectedSlotTeacherId("");
    setSelectedExtraTeacherLabel("");
    setSubmitError("");
    setCancellationScope("SPECIFIC_CLASSES");
  };

  const handleExtraSubjectSelect = (e) => {
    const nextSubjectId = e.target.value;
    const mappedTeacherId = e.option?.teacherId || "";
    const mappedTeacherName = e.option?.teacherName || "";
    setFormData((prev) => ({
      ...prev,
      extraSlot: {
        ...prev.extraSlot,
        subject_id: nextSubjectId,
        ...(isAuthority && mappedTeacherId ? { teacher_id: mappedTeacherId } : {}),
      },
    }));
    if (isAuthority) {
      setSelectedExtraTeacherLabel(mappedTeacherId ? mappedTeacherName : "");
    }
  };

  const handleExtraTeacherSelect = (e) => {
    handleExtraSlotChange(e);
    setSelectedExtraTeacherLabel(e.option?.label || "");
  };

  // Handle form field changes
  const handleChange = (e) => {
    const { name, value } = e.target;
    if (name === "type") {
      handleTypeChange(value);
      return;
    }
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleExtraSlotChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      extraSlot: {
        ...prev.extraSlot,
        [name]: value,
      },
    }));
  };

  if (!user) return <Navigate to="/login" />;
  if (!["TEACHER", "HOD", "COLLEGE_ADMIN", "PRINCIPAL"].includes(user.role)) {
    return <Navigate to="/dashboard" />;
  }

  const dashboardPath =
    user.role === "HOD"
      ? "/hod/dashboard"
      : user.role === "COLLEGE_ADMIN"
        ? "/dashboard"
        : user.role === "PRINCIPAL"
          ? "/dashboard/principal"
          : "/teacher/dashboard";

  const pageTitle =
    user.role === "HOD"
      ? "Add Holiday / Change"
      : isAdminOrPrincipal
        ? "Declare Holiday"
        : "New Request";

  const listLabel = user.role === "HOD" ? "My Entries" : "My Requests";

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
          text="Loading Exceptions..."
        />
      </div>
    </div>
  );
}
  if (loadError) {
    return (
      <ApiError
        title="Failed to Load"
        message={loadError.message}
        statusCode={loadError.statusCode}
        errorCode={loadError.errorCode}
        onRetry={() => {
          setLoadError(null);
          fetchTimetables();
        }}
        onGoBack={() => navigate("/timetable/exceptions")}
      />
    );
  }

  return (
  
<div
  className="container-fluid"
  style={{
    minHeight: "100vh",
    padding: "8px 24px 32px",
    background: "linear-gradient(135deg, #f0f4f8 0%, #e8edf2 100%)",
    width: "100%",
    maxWidth: "100%",
    boxSizing: "border-box",
  }}
>


            {/* ================= BREADCRUMB ================= */}   
                      <div
                  style={{
                    // width: "100%",
                    margin: "0 auto",
                    marginBottom: 0,
                    paddingTop: 0,
                  }}
                >
                  <div style={{ width: "100%" }}>
                    <Breadcrumb
                      items={[
                        { label: "Dashboard", path: dashboardPath },
                        { label: listLabel, path: "/timetable/exceptions" },
                        { label: pageTitle },
                      ]}
                    />
                  </div>
                </div>

 {/* ================= PAGE HEADER ================= */}
 <div className="create-exception-page-header">
<PageHeader
  icon={FaCalendarAlt}
  title={pageTitle}
  subtitle={
    isAuthority
      ? "Declare a holiday, event, or schedule change"
      : "Your HOD will approve or reject it"
  }
  actions={
    <button
      type="button"
      onClick={handleCancel}
      className="btn btn-light border px-4 py-2 d-flex align-items-center gap-2 hover-lift"
      style={{
        minHeight: "44px",
        padding: "0 18px",
        border: "1px solid rgba(255, 255, 255, 0.35)",
        borderRadius: "10px",
        background: "rgba(255, 255, 255, 0.14)",
        color: "#ffffff",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: "8px",
        fontSize: "14px",
        fontWeight: 600,
        cursor: "pointer",
        transition: "all 0.2s ease",
      }}
    >
      <FaArrowLeft />
      <span>Back</span>
    </button>
  }
/>
<style>{`
.create-exception-page-header {
  margin-bottom: 0;
}
.ce-step-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 14px;
  padding: 1.25rem 1.35rem;
  margin-bottom: 1rem;
  box-shadow: 0 2px 8px rgba(15, 58, 74, 0.04);
}
.ce-step-title {
  font-size: 1rem;
  font-weight: 700;
  color: #0f172a;
  margin-bottom: 0.9rem;
}
.ce-type-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
}
.ce-type-pill {
  padding: 0.55rem 1rem;
  border-radius: 10px;
  border: 1px solid #cbd5e1;
  background: #ffffff;
  color: #1e293b;
  font-size: 0.9rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.15s ease;
}
.ce-type-pill:hover {
  border-color: #2563eb;
  color: #1d4ed8;
}
.ce-type-pill.is-active {
  background: #2563eb;
  border-color: #2563eb;
  color: #ffffff;
  box-shadow: 0 2px 8px rgba(37, 99, 235, 0.25);
}
`}</style>
</div>

      {/* Form */}
      <div className="pt-3 pb-4">
        <div className="row justify-content-center">
          <div className="col-12">
            {submitError && (
              <MotionDiv
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="alert alert-danger d-flex align-items-center mb-3 border-0"
                role="alert"
                style={{
                  background: "#fef2f2",
                  border: "1px solid #fecaca",
                  borderRadius: "10px",
                  color: "#991b1b",
                }}
              >
                <FaInfoCircle className="me-2" />
                {submitError}
              </MotionDiv>
            )}

            <form onSubmit={handleSubmit}>
              {/* Step 1: Exception Type Pills */}
              <div className="ce-step-card">
                <div className="ce-step-title">
                  1. What do you need? <span className="text-danger">*</span>
                </div>
                <select
                  name="type"
                  value={formData.type}
                  onChange={handleChange}
                  aria-label="Exception Type"
                  style={{
                    position: "absolute",
                    width: "1px",
                    height: "1px",
                    opacity: 0,
                    pointerEvents: "none",
                  }}
                >
                  {user?.role === "HOD" && <option value="">Select type...</option>}
                  {availableExceptionTypes.map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
                <div className="ce-type-pills" role="group" aria-label="Exception types">
                  {availableExceptionTypes.map(([key, label]) => {
                    const isActive = formData.type === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => handleTypeChange(key)}
                        className={`ce-type-pill ${isActive ? "is-active" : ""}`}
                        aria-pressed={isActive}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                {!formData.type && (
                  <small className="text-muted d-block mt-2">
                    Select an option above to continue.
                  </small>
                )}
              </div>

              {formData.type && (
                <>
                  {/* Step 2: Date, Class & Details */}
                  <div className="ce-step-card">
                    <div className="ce-step-title">
                      {isSlotScopedType
                        ? "2. Pick date, then class"
                        : "2. Pick date & details"}
                    </div>

                  {/* Holiday Scope Toggle (Authority only) */}
                  {isAuthority && isHolidayType && (
                    <div className="mb-4">
                      <label className="form-label fw-bold text-dark mb-2">
                        Holiday Scope <span className="text-danger">*</span>
                      </label>
                      <div className="d-flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setHolidayScope("ALL_TIMETABLES")}
                          className={`btn px-3 py-2 fw-semibold ${
                            holidayScope === "ALL_TIMETABLES"
                              ? "btn-primary"
                              : "btn-outline-secondary"
                          }`}
                          style={{ borderRadius: "10px" }}
                        >
                          All Published Timetables ({user?.role === "HOD" ? "Department-wide" : "College-wide"})
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setHolidayScope("SINGLE_TIMETABLE");
                            setEndDate("");
                          }}
                          className={`btn px-3 py-2 fw-semibold ${
                            holidayScope === "SINGLE_TIMETABLE"
                              ? "btn-primary"
                              : "btn-outline-secondary"
                          }`}
                          style={{ borderRadius: "10px" }}
                        >
                          Single Timetable Only
                        </button>
                      </div>
                      <small className="text-muted d-block mt-1">
                        Full-day holidays mark all classes in the selected scope as Holiday and block attendance on that date.
                      </small>
                    </div>
                  )}

                  {/* Timetable Selection (hidden for CANCELLED which loads all classes, and for All-Timetable Holiday scope) */}
                  {!isCancelledType && !isHolidayAllTimetables && (
                    <div className="mb-4">
                      <label className="form-label fw-bold text-dark mb-2">
                        Timetable <span className="text-danger">*</span>
                      </label>
                      {timetables.length === 0 ? (
                        <div
                          className="alert alert-warning mb-0"
                          role="status"
                          style={{ borderRadius: "10px" }}
                        >
                          No published timetables found. Please publish a timetable first.
                        </div>
                      ) : (
                        <div className="position-relative">
                          <select
                            className="form-select border-0"
                            value={selectedTimetable?._id || ""}
                            onChange={(e) => {
                              const tt = timetables.find(
                                (t) => t._id === e.target.value,
                              );
                              setSelectedTimetable(tt);
                            }}
                            required
                            style={{
                              background: "#f8fafc",
                              borderRadius: "12px",
                              padding: "0.85rem 3rem 0.85rem 1rem",
                              boxShadow: "0 1px 3px rgba(0, 0, 0, 0.05)",
                              border: "1px solid #e2e8f0",
                              appearance: "none",
                              WebkitAppearance: "none",
                              MozAppearance: "none",
                              cursor: "pointer",
                            }}
                          >
                            <option value="">Select a timetable...</option>
                            {timetables.map((tt) => (
                              <option key={tt._id} value={tt._id}>
                                {tt.name} (Sem {tt.semester})
                              </option>
                            ))}
                          </select>
                          <div
                            className="position-absolute top-50 end-0 translate-middle-y me-3 pointer-events-none"
                            style={{ color: "#64748b" }}
                          >
                            <FaChevronDown size={12} />
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Cancellation Scope Toggle (Specific Class(es) vs Entire Day(s)) */}
                  {isCancelledType && (
                    <div className="mb-4">
                      <label className="form-label fw-bold text-dark mb-2">
                        Cancellation Scope <span className="text-danger">*</span>
                      </label>
                      <div className="d-flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setCancellationScope("SPECIFIC_CLASSES");
                            setEndDate("");
                          }}
                          className={`btn px-3 py-2 fw-semibold ${
                            cancellationScope === "SPECIFIC_CLASSES"
                              ? "btn-primary"
                              : "btn-outline-secondary"
                          }`}
                          style={{ borderRadius: "10px" }}
                        >
                          Specific Class(es)
                        </button>
                        <button
                          type="button"
                          onClick={() => setCancellationScope("ENTIRE_DAYS")}
                          className={`btn px-3 py-2 fw-semibold ${
                            cancellationScope === "ENTIRE_DAYS"
                              ? "btn-primary"
                              : "btn-outline-secondary"
                          }`}
                          style={{ borderRadius: "10px" }}
                        >
                          Entire Day(s)
                        </button>
                      </div>
                      <small className="text-muted d-block mt-1">
                        {user?.role === "HOD"
                          ? cancellationScope === "SPECIFIC_CLASSES"
                            ? "Pick exact scheduled classes to cancel (use Filter by Teacher above to narrow to one faculty member)."
                            : selectedSlotTeacherId
                              ? "Cancels all scheduled classes for the selected teacher across the chosen day(s)."
                              : "Select a teacher above to auto-select their full day(s), or click Select All below to cancel all department classes."
                          : cancellationScope === "SPECIFIC_CLASSES"
                            ? "Pick exact scheduled classes you want to cancel (only your selected slots will be marked cancelled)."
                            : "Cancel all of your own scheduled classes across one or more days. Other teachers' classes remain unaffected."}
                      </small>
                    </div>
                  )}

                  {/* Exception Date / Date Range */}
                  <div className="row g-3 mb-4">
                    <div className={isCancelledType || isHolidayAllTimetables ? "col-md-6" : "col-12"}>
                      <label className="form-label fw-bold text-dark mb-2">
                        {(isCancelledType && cancellationScope === "ENTIRE_DAYS") || isHolidayAllTimetables
                          ? "From Date"
                          : isCancelledType
                            ? "Start Date"
                            : "Exception Date"}{" "}
                        <span className="text-danger">*</span>
                      </label>
                      <input
                        type="date"
                        className="form-control border-0"
                        name="exceptionDate"
                        value={formData.exceptionDate}
                        onChange={handleChange}
                        required
                        style={{
                          background: "#f8fafc",
                          borderRadius: "12px",
                          padding: "0.85rem 1rem",
                          boxShadow: "0 1px 3px rgba(0, 0, 0, 0.05)",
                          border: "1px solid #e2e8f0",
                          cursor: "pointer",
                        }}
                      />
                    </div>
                    {(isCancelledType || isHolidayAllTimetables) && (
                      <div className="col-md-6">
                        <label className="form-label fw-bold text-dark mb-2">
                          {(isCancelledType && cancellationScope === "ENTIRE_DAYS") || isHolidayAllTimetables
                            ? "To Date (Optional, for multi-day)"
                            : "End Date (Optional)"}
                        </label>
                        <input
                          type="date"
                          className="form-control border-0"
                          name="endDate"
                          min={formData.exceptionDate || undefined}
                          value={endDate}
                          onChange={(e) => setEndDate(e.target.value)}
                          style={{
                            background: "#f8fafc",
                            borderRadius: "12px",
                            padding: "0.85rem 1rem",
                            boxShadow: "0 1px 3px rgba(0, 0, 0, 0.05)",
                            border: "1px solid #e2e8f0",
                            cursor: "pointer",
                          }}
                        />
                      </div>
                    )}
                  </div>

                  {/* HOD Teacher Filter for Slot-Scoped Exceptions */}
                  {user?.role === "HOD" && isSlotScopedType && (
                    <div className="mb-4">
                      <div className="d-flex justify-content-between align-items-center mb-2">
                        <label className="form-label fw-bold text-dark mb-0">
                          Filter by Teacher (Optional)
                        </label>
                        {selectedSlotTeacherId && (
                          <button
                            type="button"
                            className="btn btn-sm btn-link p-0 text-decoration-none"
                            onClick={() => setSelectedSlotTeacherId("")}
                          >
                            Show all department teachers
                          </button>
                        )}
                      </div>
                      <SearchableSelect
                        value={selectedSlotTeacherId}
                        onChange={(e) => setSelectedSlotTeacherId(e.target.value)}
                        fetchOptions={fetchTeachersForSearch}
                        placeholder="All department teachers (or search teacher)..."
                        aria-label="Filter slots by teacher"
                        style={{ minHeight: "44px" }}
                      />
                    </div>
                  )}

                  {/* Scheduled Class Selection for Slot-Scoped Exceptions */}
                  {isSlotScopedType && formData.exceptionDate && (
                    <div
                      className="mb-4 p-3 rounded"
                      style={{
                        background: "#f8fafc",
                        border: "1px solid #e2e8f0",
                        borderRadius: "14px",
                      }}
                    >
                      <div className="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-2">
                        <label className="form-label fw-bold text-dark mb-0">
                          {isCancelledType
                            ? user?.role === "HOD"
                              ? `Department Scheduled Classes (${selectedSlotKeys.length} selected)`
                              : `Your Scheduled Classes (${selectedSlotKeys.length} selected)`
                            : "Select Target Class *"}
                        </label>
                        {isCancelledType &&
                          (cancellationScope === "SPECIFIC_CLASSES" ||
                            (user?.role === "HOD" && !selectedSlotTeacherId)) &&
                          scheduledSlots.some((s) => !s.existingException) && (
                            <div className="d-flex gap-2">
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-primary"
                                onClick={() =>
                                  setSelectedSlotKeys(
                                    scheduledSlots
                                      .filter((s) => !s.existingException)
                                      .map((s) => `${s.date}__${s.slot_id}`),
                                  )
                                }
                              >
                                Select All
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-secondary"
                                onClick={() => setSelectedSlotKeys([])}
                              >
                                Clear
                              </button>
                            </div>
                          )}
                      </div>

                      {loadingSlots ? (
                        <div className="text-muted small py-2">
                          {user?.role === "HOD"
                            ? "Loading scheduled classes..."
                            : "Loading your scheduled classes..."}
                        </div>
                      ) : scheduledSlots.length === 0 ? (
                        <div className="text-muted small py-2">
                          {user?.role === "HOD"
                            ? "No scheduled classes found for the selected filter and date(s)."
                            : "No scheduled classes found for you on the selected date(s)."}
                        </div>
                      ) : (
                        <div className="d-flex flex-column gap-2" style={{ maxHeight: "260px", overflowY: "auto" }}>
                          {scheduledSlots.map((slot) => {
                            const key = `${slot.date}__${slot.slot_id}`;
                            const isChecked = selectedSlotKeys.includes(key);
                            const isLocked = Boolean(slot.existingException);
                            return (
                              <label
                                key={key}
                                className="d-flex align-items-center justify-content-between gap-2 p-2 rounded"
                                style={{
                                  background: isChecked ? "#eff6ff" : "#ffffff",
                                  border: `1px solid ${isChecked ? "#93c5fd" : "#e2e8f0"}`,
                                  cursor: isLocked ? "not-allowed" : "pointer",
                                  opacity: isLocked ? 0.65 : 1,
                                }}
                              >
                                <div className="d-flex align-items-center gap-2">
                                  <input
                                    type={isCancelledType ? "checkbox" : "radio"}
                                    name="selectedSlot"
                                    checked={isChecked}
                                    disabled={isLocked}
                                    onChange={() => {
                                      if (isLocked) return;
                                      if (isCancelledType) {
                                        setSelectedSlotKeys((prev) =>
                                          prev.includes(key)
                                            ? prev.filter((k) => k !== key)
                                            : [...prev, key],
                                        );
                                      } else {
                                        setSelectedSlotKeys([key]);
                                      }
                                    }}
                                  />
                                  <div>
                                    <div className="fw-semibold text-dark small">
                                      {slot.subject?.code ? `${slot.subject.code} - ` : ""}
                                      {slot.subject?.name || "Subject"} ({slot.startTime} - {slot.endTime})
                                    </div>
                                    <div className="text-muted" style={{ fontSize: "0.75rem" }}>
                                      {slot.date} ({slot.day}) · {slot.timetableName} (Sem {slot.semester}
                                      {slot.division ? ` - Div ${slot.division}` : ""})
                                      {slot.teacher?.name ? ` · ${slot.teacher.name}` : ""}
                                      {slot.room ? ` · Room ${slot.room}` : ""}
                                    </div>
                                  </div>
                                </div>
                                {slot.existingException && (
                                  <span className="badge bg-warning text-dark">
                                    {slot.existingException.type} ({slot.existingException.status})
                                  </span>
                                )}
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* RESCHEDULED: Rescheduled Date */}
                  {formData.type === "RESCHEDULED" && (
                    <div className="mb-3">
                      <label className="form-label fw-bold text-dark mb-2">
                        Rescheduled To <span className="text-danger">*</span>
                      </label>
                      <input
                        type="date"
                        className="form-control"
                        name="rescheduledTo"
                        value={formData.rescheduledTo}
                        onChange={handleChange}
                        required
                        style={{
                          background: "#ffffff",
                          borderRadius: "10px",
                          padding: "0.75rem 0.9rem",
                          border: "1px solid #cbd5e1",
                          cursor: "pointer",
                        }}
                      />
                    </div>
                  )}

                  {/* ROOM_CHANGE: New Room Field */}
                  {formData.type === "ROOM_CHANGE" && (
                    <div className="mb-3">
                      <label className="form-label fw-bold text-dark mb-2">
                        <FaDoorOpen className="me-2" />
                        New Room <span className="text-danger">*</span>
                      </label>
                      <input
                        type="text"
                        className="form-control"
                        name="newRoom"
                        value={formData.newRoom}
                        onChange={handleChange}
                        placeholder="Enter new room number"
                        required
                        style={{
                          background: "#ffffff",
                          borderRadius: "10px",
                          padding: "0.75rem 0.9rem",
                          border: "1px solid #cbd5e1",
                        }}
                      />
                    </div>
                  )}

                  {/* TEACHER_CHANGE: Substitute Teacher Dropdown */}
                  {formData.type === "TEACHER_CHANGE" && (
                    <div className="mb-3">
                      <label className="form-label fw-bold text-dark mb-2">
                        <FaUser className="me-2" />
                        Substitute Teacher <span className="text-danger">*</span>
                      </label>
                      <SearchableSelect
                        value={formData.substituteTeacher}
                        onChange={(e) =>
                          setFormData((prev) => ({
                            ...prev,
                            substituteTeacher: e.target.value,
                          }))
                        }
                        fetchOptions={fetchSubstituteTeachersForSearch}
                        placeholder="Search teacher by name..."
                        aria-label="Select substitute teacher"
                        style={{ minHeight: "44px" }}
                      />
                    </div>
                  )}

                  {/* EXTRA: Extra Slot Details */}
                  {formData.type === "EXTRA" && (
                    <div
                      className="mt-2 p-3 rounded"
                      style={{
                        background: "#f8fafc",
                        border: "1px solid #e2e8f0",
                        borderRadius: "12px",
                      }}
                    >
                      <h6
                        className="fw-bold mb-3"
                        style={{ color: "#0f3a4a" }}
                      >
                        <FaCalendarAlt className="me-2" />
                        Extra Slot Details
                      </h6>

                      <div className="row g-3">
                        <div className="col-md-6">
                          <label className="form-label fw-medium text-dark mb-2">
                            Start Time <span className="text-danger">*</span>
                          </label>
                          <input
                            type="time"
                            className="form-control"
                            name="startTime"
                            value={formData.extraSlot.startTime}
                            onChange={handleExtraSlotChange}
                            required
                            style={{
                              background: "white",
                              borderRadius: "10px",
                              padding: "0.75rem 0.85rem",
                              border: "1px solid #cbd5e1",
                              cursor: "pointer",
                            }}
                          />
                        </div>
                        <div className="col-md-6">
                          <label className="form-label fw-medium text-dark mb-2">
                            End Time <span className="text-danger">*</span>
                          </label>
                          <input
                            type="time"
                            className="form-control"
                            name="endTime"
                            value={formData.extraSlot.endTime}
                            onChange={handleExtraSlotChange}
                            required
                            style={{
                              background: "white",
                              borderRadius: "10px",
                              padding: "0.75rem 0.85rem",
                              border: "1px solid #cbd5e1",
                              cursor: "pointer",
                            }}
                          />
                        </div>
                        <div className="col-md-6">
                          <label className="form-label fw-medium text-dark mb-2">
                            Subject <span className="text-danger">*</span>
                          </label>
                          <SearchableSelect
                            value={formData.extraSlot.subject_id}
                            onChange={handleExtraSubjectSelect}
                            fetchOptions={fetchSubjectsForSearch}
                            placeholder="Search subject..."
                            aria-label="Select subject"
                            name="subject_id"
                            style={{ minHeight: "44px" }}
                          />
                        </div>
                        <div className="col-md-6">
                          <label className="form-label fw-medium text-dark mb-2">
                            Teacher <span className="text-danger">*</span>
                          </label>
                          {!isAuthority ? (
                            <input
                              type="text"
                              className="form-control"
                              value={
                                myTeacherProfile?.name ||
                                user?.name ||
                                "Current Teacher (Self)"
                              }
                              readOnly
                              disabled
                              style={{
                                background: "#f1f5f9",
                                borderRadius: "10px",
                                padding: "0.75rem 0.85rem",
                                border: "1px solid #cbd5e1",
                                color: "#334155",
                              }}
                            />
                          ) : (
                            <SearchableSelect
                              value={formData.extraSlot.teacher_id}
                              onChange={handleExtraTeacherSelect}
                              fetchOptions={fetchTeachersForSearch}
                              selectedLabel={selectedExtraTeacherLabel}
                              placeholder="Search teacher..."
                              aria-label="Select teacher"
                              name="teacher_id"
                              style={{ minHeight: "44px" }}
                            />
                          )}
                        </div>
                        <div className="col-12">
                          <label className="form-label fw-medium text-dark mb-2">
                            Room (Optional)
                          </label>
                          <input
                            type="text"
                            className="form-control"
                            name="room"
                            value={formData.extraSlot.room}
                            onChange={handleExtraSlotChange}
                            placeholder="Room number (optional)"
                            style={{
                              background: "white",
                              borderRadius: "10px",
                              padding: "0.75rem 0.85rem",
                              border: "1px solid #cbd5e1",
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  )}
                  </div>

                  {/* Step 3: Reason */}
                  <div className="ce-step-card">
                    <div className="ce-step-title">
                      3. Why? <span className="text-danger">*</span>
                    </div>
                    <label className="form-label fw-medium text-dark mb-2">
                      Reason
                    </label>
                    <textarea
                      className="form-control"
                      name="reason"
                      value={formData.reason}
                      onChange={handleChange}
                      rows="3"
                      placeholder="Enter reason for this request..."
                      required
                      style={{
                        background: "#ffffff",
                        borderRadius: "10px",
                        padding: "0.75rem 0.9rem",
                        border: "1px solid #cbd5e1",
                        resize: "vertical",
                      }}
                    />
                  </div>
                </>
              )}

              {/* Action Buttons */}
              <div className="d-flex gap-2 justify-content-start mt-3">
                <MotionButton
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  type="submit"
                  className="btn px-4 py-2 fw-bold text-white"
                  disabled={submitting || !formData.type}
                  style={{
                    background: "#2563eb",
                    borderRadius: "10px",
                    boxShadow: "0 2px 8px rgba(37, 99, 235, 0.25)",
                    opacity: submitting || !formData.type ? 0.65 : 1,
                  }}
                >
                  {submitting
                    ? "Submitting..."
                    : isAuthority
                      ? "Save & Apply Exception"
                      : "Send to HOD"}
                </MotionButton>
                <MotionButton
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  type="button"
                  className="btn px-4 py-2 fw-medium"
                  onClick={handleCancel}
                  disabled={submitting}
                  style={{
                    background: "#ffffff",
                    border: "1px solid #cbd5e1",
                    color: "#334155",
                    borderRadius: "10px",
                  }}
                >
                  Cancel
                </MotionButton>
              </div>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
