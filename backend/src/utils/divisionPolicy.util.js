const Timetable = require("../models/timetable.model");

const extractRefId = (val) => {
  if (!val) return null;
  if (typeof val === "object" && val._id) return String(val._id);
  return String(val);
};

const normalizeDivisionValue = (value) => {
  if (value === undefined || value === null) return null;
  const trimmed = String(value).trim().toUpperCase();
  return trimmed.length > 0 ? trimmed : null;
};

/**
 * Pure resolver: computes division metadata solely from active timetable rows.
 */
const resolveDivisionPolicyResult = ({
  timetables = [],
  currentStudentDivision = null,
} = {}) => {
  const timetableDivisionSet = new Set();
  let hasCommonTimetable = false;

  for (const tt of timetables) {
    const div = normalizeDivisionValue(tt?.division);
    if (div) {
      timetableDivisionSet.add(div);
    } else if (tt) {
      hasCommonTimetable = true;
    }
  }

  const timetableDivisions = Array.from(timetableDivisionSet).sort();

  const assignableDivisionSet = new Set(timetableDivisionSet);
  const normalizedStudentDiv = normalizeDivisionValue(currentStudentDivision);
  if (normalizedStudentDiv) {
    assignableDivisionSet.add(normalizedStudentDiv);
  }

  return {
    divisions: Array.from(assignableDivisionSet).sort(),
    timetableDivisions,
    hasCommonTimetable,
    hasActiveTimetable: timetables.length > 0,
    divisionRequired: timetableDivisions.length > 0,
  };
};

/**
 * Resolves valid timetable divisions and timetable presence for a single student.
 */
const resolveStudentDivisionRequirement = async (
  student,
  { session = null, includeStudentDivision = false } = {},
) => {
  if (!student) {
    return resolveDivisionPolicyResult();
  }

  const collegeId = extractRefId(student.college_id);
  const departmentId = extractRefId(student.department_id);
  const courseId = extractRefId(student.course_id);

  const timetableQuery = {
    college_id: collegeId,
    status: { $ne: "ARCHIVED" },
  };
  if (departmentId) timetableQuery.department_id = departmentId;
  if (courseId) timetableQuery.course_id = courseId;
  if (student.currentSemester !== undefined && student.currentSemester !== null) {
    timetableQuery.semester = Number(student.currentSemester);
  }
  if (student.currentAcademicYear) {
    timetableQuery.academicYear = String(student.currentAcademicYear).trim();
  }

  const timetables =
    collegeId && courseId
      ? await Timetable.find(timetableQuery)
          .select("division")
          .session(session || null)
          .lean()
      : [];

  return resolveDivisionPolicyResult({
    timetables,
    currentStudentDivision: includeStudentDivision ? student.division : null,
  });
};

/**
 * Batch-attaches `divisionRequired`, `hasCommonTimetable`, and `hasActiveTimetable`
 * (and `timetableDivisions` when `includeTimetableDivisions` is true)
 * to a list of student documents/objects in a single Timetable query.
 */
const attachDivisionRequirementToStudents = async (
  students,
  collegeId,
  { includeTimetableDivisions = false } = {},
) => {
  if (!Array.isArray(students) || students.length === 0) return [];

  const plainStudents = students.map((s) =>
    typeof s?.toObject === "function" ? s.toObject() : { ...s },
  );

  const courseIds = [
    ...new Set(
      plainStudents
        .map((s) => extractRefId(s.course_id))
        .filter(Boolean),
    ),
  ];

  const timetables =
    courseIds.length > 0
      ? await Timetable.find({
          ...(collegeId ? { college_id: collegeId } : {}),
          course_id: { $in: courseIds },
          status: { $ne: "ARCHIVED" },
        })
          .select("department_id course_id semester academicYear division")
          .lean()
      : [];

  const timetablesByCourse = new Map();
  for (const tt of timetables) {
    const cid = String(tt.course_id);
    if (!timetablesByCourse.has(cid)) {
      timetablesByCourse.set(cid, []);
    }
    timetablesByCourse.get(cid).push(tt);
  }

  return plainStudents.map((student) => {
    const cid = extractRefId(student.course_id);
    const did = extractRefId(student.department_id);
    const sem =
      student.currentSemester !== undefined && student.currentSemester !== null
        ? Number(student.currentSemester)
        : null;
    const ay = student.currentAcademicYear
      ? String(student.currentAcademicYear).trim()
      : null;

    const matchingTimetables = (cid ? timetablesByCourse.get(cid) || [] : []).filter(
      (tt) => {
        if (did && tt.department_id && String(tt.department_id) !== did) return false;
        if (sem !== null && Number(tt.semester) !== sem) return false;
        if (ay && tt.academicYear && String(tt.academicYear).trim() !== ay) {
          return false;
        }
        return true;
      },
    );

    const meta = resolveDivisionPolicyResult({
      timetables: matchingTimetables,
      currentStudentDivision: null,
    });

    const normalizedAssigned = normalizeDivisionValue(student.division);
    const hasUnlistedDivision = Boolean(
      normalizedAssigned &&
      meta.timetableDivisions.length > 0 &&
      !meta.timetableDivisions.includes(normalizedAssigned),
    );

    return {
      ...student,
      divisionRequired: meta.divisionRequired,
      hasCommonTimetable: meta.hasCommonTimetable,
      hasActiveTimetable: meta.hasActiveTimetable,
      hasUnlistedDivision,
      ...(includeTimetableDivisions
        ? { timetableDivisions: meta.timetableDivisions }
        : {}),
    };
  });
};

module.exports = {
  normalizeDivisionValue,
  resolveDivisionPolicyResult,
  resolveStudentDivisionRequirement,
  attachDivisionRequirementToStudents,
};
