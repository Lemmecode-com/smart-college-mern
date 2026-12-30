/**
 * Filters candidate teachers to those eligible to act as a substitute for a given course.
 * Excludes the original slot teacher (when provided) and matches against
 * teacher.courses by course ID.
 */
export function filterEligibleSubstituteTeachers(
  teachers = [],
  courseId = null,
  originalTeacherId = null,
) {
  const excludedTeacherIds = new Set(
    (Array.isArray(originalTeacherId)
      ? originalTeacherId
      : originalTeacherId
        ? [originalTeacherId]
        : []
    )
      .map((id) => (id?._id ? String(id._id) : id ? String(id) : ""))
      .filter(Boolean),
  );
  const targetCourseId = courseId?._id
    ? String(courseId._id)
    : courseId
      ? String(courseId)
      : null;

  return (Array.isArray(teachers) ? teachers : []).filter((teacher) => {
    if (!teacher?._id) return false;
    if (excludedTeacherIds.has(String(teacher._id))) return false;
    if (!targetCourseId) return true;

    const teacherCourses = Array.isArray(teacher.courses)
      ? teacher.courses
      : [];

    const inCourses = teacherCourses.some((course) => {
      if (!course) return false;
      const candId =
        typeof course === "object"
          ? String(course._id || "")
          : String(course);
      return Boolean(candId && candId === targetCourseId);
    });
    if (inCourses) return true;

    const teacherSubjects = [
      ...(Array.isArray(teacher.subjects) ? teacher.subjects : []),
      ...(Array.isArray(teacher.assignedSubjects)
        ? teacher.assignedSubjects
        : []),
    ];

    return teacherSubjects.some((subj) => {
      if (!subj || typeof subj !== "object") return false;
      const subjCourseId =
        typeof subj.course_id === "object"
          ? String(subj.course_id?._id || "")
          : String(subj.course_id || "");
      return Boolean(subjCourseId && subjCourseId === targetCourseId);
    });
  });
}
