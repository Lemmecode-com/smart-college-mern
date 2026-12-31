const Teacher = require("../models/teacher.model");
const Subject = require("../models/subject.model");
const TimetableSlot = require("../models/timetableSlot.model");
const Timetable = require("../models/timetable.model");
const { parseLocalDateSafe } = require("../utils/date.utils");
const AppError = require("../utils/AppError");

async function assertActiveTeacher(teacherId, collegeId, departmentId, label) {
  const teacher = await Teacher.findOne({
    _id: teacherId,
    college_id: collegeId,
    department_id: departmentId,
    status: "ACTIVE",
  });
  if (!teacher) {
    throw new AppError(
      `${label || "Teacher"} not found or inactive`,
      404,
      "TEACHER_NOT_FOUND",
    );
  }
  return teacher;
}

async function assertActiveSubject(subjectId, collegeId, departmentId) {
  const subject = await Subject.findOne({
    _id: subjectId,
    college_id: collegeId,
    department_id: departmentId,
    status: "ACTIVE",
  });
  if (!subject) {
    throw new AppError("Subject not found or inactive", 404, "SUBJECT_NOT_FOUND");
  }
  return subject;
}

async function assertSlotInTimetable(slotId, timetableId, collegeId) {
  const slot = await TimetableSlot.findOne({
    _id: slotId,
    timetable_id: timetableId,
    college_id: collegeId,
  });
  if (!slot) {
    throw new AppError("Slot not found in timetable", 404, "SLOT_NOT_FOUND");
  }
  return slot;
}

/**
 * Ensures a substitute teacher is assigned to the slot/timetable's course
 * (i.e. Teacher.courses includes the subject's or timetable's course_id).
 */
async function assertSubstituteTeacherCourseMatch(
  slot,
  substituteTeacherDoc,
  collegeId,
  timetable = null,
) {
  let courseId = timetable?.course_id?._id || timetable?.course_id || null;

  const slotSubjectId = slot?.subject_id?._id || slot?.subject_id;
  if (slotSubjectId) {
    const slotSubject = await Subject.findOne({
      _id: slotSubjectId,
      college_id: collegeId,
    })
      .select("_id name course_id")
      .lean();

    if (!slotSubject) {
      throw new AppError("Slot subject not found", 404, "SUBJECT_NOT_FOUND");
    }
    if (slotSubject.course_id) {
      courseId = slotSubject.course_id;
    }
  }

  if (!courseId) {
    return;
  }

  const teacherCourses = Array.isArray(substituteTeacherDoc?.courses)
    ? substituteTeacherDoc.courses
    : [];

  let teachesCourse = teacherCourses.some(
    (c) => String(c?._id || c) === String(courseId),
  );

  if (!teachesCourse) {
    const teacherSubjectIds = (
      Array.isArray(substituteTeacherDoc?.subjects)
        ? substituteTeacherDoc.subjects
        : []
    )
      .map((s) => s?._id || s)
      .filter(Boolean);

    const subjectInCourse = await Subject.findOne({
      college_id: collegeId,
      course_id: courseId,
      status: "ACTIVE",
      $or: [
        { teacher_id: substituteTeacherDoc._id || substituteTeacherDoc },
        ...(teacherSubjectIds.length > 0
          ? [{ _id: { $in: teacherSubjectIds } }]
          : []),
      ],
    })
      .select("_id")
      .lean();

    teachesCourse = Boolean(subjectInCourse);
  }

  if (!teachesCourse) {
    throw new AppError(
      `${substituteTeacherDoc?.name || "Substitute teacher"} is not assigned to this course. Only a teacher assigned to the course can be set as substitute.`,
      409,
      "TEACHER_COURSE_MISMATCH",
    );
  }
}

async function validateExceptionReferences({
  type,
  substituteTeacher,
  extraSlot,
  rescheduledSlotId,
  collegeId,
  departmentId,
  timetableId,
  slotId,
  timetable = null,
}) {
  let slot = null;
  if (slotId) {
    slot = await assertSlotInTimetable(slotId, timetableId, collegeId);
  }

  if (type === "TEACHER_CHANGE" && substituteTeacher) {
    const subTeacher = await assertActiveTeacher(
      substituteTeacher,
      collegeId,
      departmentId,
      "Substitute teacher",
    );
    if (slot) {
      const resolvedTimetable =
        timetable ||
        (timetableId
          ? await Timetable.findOne({ _id: timetableId, college_id: collegeId })
              .select("course_id")
              .lean()
          : null);
      await assertSubstituteTeacherCourseMatch(
        slot,
        subTeacher,
        collegeId,
        resolvedTimetable,
      );
    }
  }

  if (type === "EXTRA" && extraSlot) {
    if (extraSlot.teacher_id) {
      await assertActiveTeacher(extraSlot.teacher_id, collegeId, departmentId, "Extra class teacher");
    }
    if (extraSlot.subject_id) {
      await assertActiveSubject(extraSlot.subject_id, collegeId, departmentId);
    }
    if (
      extraSlot.teacher_id &&
      extraSlot.subject_id &&
      extraSlot.startTime &&
      extraSlot.endTime
    ) {
      const subject = await Subject.findById(extraSlot.subject_id);
      if (
        subject &&
        subject.teacher_id &&
        subject.teacher_id.toString() !== extraSlot.teacher_id.toString()
      ) {
        throw new AppError(
          "Extra class teacher must match subject mapping",
          409,
          "TEACHER_SUBJECT_MISMATCH",
        );
      }
    }
  }

  if (rescheduledSlotId) {
    await assertSlotInTimetable(rescheduledSlotId, timetableId, collegeId);
  }
}

async function validateExceptionForApproval(exceptionId, collegeId) {
  const TimetableException = require("../models/timetableException.model");
  const exception = await TimetableException.findOne({
    _id: exceptionId,
    college_id: collegeId,
  });
  if (!exception) {
    throw new AppError("Exception not found", 404, "EXCEPTION_NOT_FOUND");
  }

  const timetable = await Timetable.findOne({
    _id: exception.timetable_id,
    college_id: collegeId,
  });
  if (!timetable) {
    throw new AppError("Referenced timetable not found", 404, "TIMETABLE_NOT_FOUND");
  }
  if (timetable.status !== "PUBLISHED") {
    throw new AppError("Timetable is not active", 409, "TIMETABLE_NOT_ACTIVE");
  }

  await validateExceptionReferences({
    type: exception.type,
    substituteTeacher: exception.substituteTeacher,
    extraSlot: exception.extraSlot,
    rescheduledSlotId: exception.rescheduledSlotId,
    collegeId: exception.college_id,
    departmentId: timetable.department_id,
    timetableId: exception.timetable_id,
    slotId: exception.slot_id,
    timetable,
  });

  return { exception, timetable };
}

module.exports = {
  validateExceptionReferences,
  validateExceptionForApproval,
  assertActiveTeacher,
  assertActiveSubject,
  assertSlotInTimetable,
  assertSubstituteTeacherCourseMatch,
};
