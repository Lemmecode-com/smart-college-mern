const Timetable = require("../models/timetable.model");
const TimetableSlot = require("../models/timetableSlot.model");
const TimetableException = require("../models/timetableException.model");
const Teacher = require("../models/teacher.model");
const Student = require("../models/student.model");
const Subject = require("../models/subject.model");
const User = require("../models/user.model");
const AuditLog = require("../models/auditLog.model");
const Notification = require("../models/notification.model");
const AppError = require("../utils/AppError");
const ApiResponse = require("../utils/ApiResponse");
const teacherService = require("../services/teacher.service");
const exceptionValidationService = require("../services/exceptionValidation.service");
const {
  validateExceptionForApproval,
  validateExceptionReferences,
  assertActiveTeacher,
  assertSubstituteTeacherCourseMatch,
} = require("../services/exceptionReferenceValidation.service");
const { cache: scheduleCache } = require("../services/scheduleCache.service");
const {
  parseLocalDateSafe,
  getDayName,
  formatDate,
  getISTDayBounds,
} = require("../utils/date.utils");
const { assertTimetableMutable } = require("../utils/timetableLifecycle.util");

const AUTHORITY_ONLY_EXCEPTION_TYPES = new Set([
  "HOLIDAY",
  "EXAM",
  "SPECIAL_EVENT",
]);

const SLOT_SCOPED_TEACHER_EXCEPTION_TYPES = new Set([
  "CANCELLED",
  "ROOM_CHANGE",
  "TEACHER_CHANGE",
  "RESCHEDULED",
]);

async function resolveExceptionActor(req, timetable = null) {
  if (!["TEACHER", "HOD", "COLLEGE_ADMIN", "PRINCIPAL"].includes(req.user.role)) {
    throw new AppError(
      "Only teachers, HOD, Principal, or College Admin can create exceptions",
      403,
      "UNAUTHORIZED_ROLE",
    );
  }

  if (["COLLEGE_ADMIN", "PRINCIPAL"].includes(req.user.role)) {
    return {
      teacher: null,
      isHOD: false,
      isAuthority: true,
    };
  }

  const teacher = await teacherService.getTeacherWithValidation(
    req.user.id,
    req.college_id,
    true,
  );
  const { isHOD = false } =
    (await teacherService.getHODStatus(teacher, req.college_id)) || {};

  if (
    timetable &&
    teacher.department_id.toString() !== timetable.department_id.toString()
  ) {
    throw new AppError(
      "Access denied: You can only create exceptions for timetables in your department",
      403,
      "DEPARTMENT_MISMATCH",
    );
  }

  return {
    teacher,
    isHOD,
    isAuthority: Boolean(isHOD || req.user.role === "HOD"),
  };
}

async function enforceExceptionCreationPolicy({
  type,
  slot_id,
  extraSlot,
  timetableId,
  collegeId,
  actor,
}) {
  if (!actor.isAuthority && AUTHORITY_ONLY_EXCEPTION_TYPES.has(type)) {
    throw new AppError(
      "Only HOD, Principal, or College Admin can declare HOLIDAY, EXAM, or SPECIAL_EVENT exceptions",
      403,
      "AUTHORITY_REQUIRED_FOR_EXCEPTION_TYPE",
    );
  }

  if (SLOT_SCOPED_TEACHER_EXCEPTION_TYPES.has(type)) {
    if (!slot_id) {
      throw new AppError(
        "Please select a specific class slot for this exception",
        400,
        "SLOT_REQUIRED",
      );
    }
    await assertTeacherOwnsSlot(
      slot_id,
      timetableId,
      actor.teacher?._id,
      collegeId,
      actor.isAuthority,
    );
  }

  if (!actor.isAuthority && type === "EXTRA" && extraSlot) {
    if (
      extraSlot.teacher_id &&
      String(extraSlot.teacher_id) !== String(actor.teacher?._id)
    ) {
      throw new AppError(
        "Teachers can only request extra classes assigned to themselves",
        403,
        "EXTRA_TEACHER_MISMATCH",
      );
    }
    if (!extraSlot.teacher_id && actor.teacher?._id) {
      extraSlot.teacher_id = actor.teacher._id;
    }
  }
}

async function buildApprovalSearchFilter({
  collegeId,
  timetableIds,
  search,
  searchTeacher,
  searchSubject,
}) {
  const teacherTerm = (searchTeacher || search || "").trim();
  const subjectTerm = (searchSubject || search || "").trim();
  const conditions = [];

  if (teacherTerm) {
    const teacherRegex = new RegExp(teacherTerm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const matchingUsers = await User.find({
      college_id: collegeId,
      $or: [{ name: teacherRegex }, { email: teacherRegex }],
    }).select("_id");
    const userIds = matchingUsers.map((u) => u._id);

    const teacherDocs = await Teacher.find({
      college_id: collegeId,
      name: teacherRegex,
    }).select("_id user_id");
    teacherDocs.forEach((t) => {
      if (t.user_id) userIds.push(t.user_id);
    });
    const teacherIds = teacherDocs.map((t) => t._id);

    const teacherConds = [{ createdBy: { $in: userIds } }];
    if (teacherIds.length > 0) {
      teacherConds.push({ substituteTeacher: { $in: teacherIds } });
    }
    if (searchTeacher) {
      conditions.push({ $or: teacherConds });
    } else {
      conditions.push(...teacherConds);
    }
  }

  if (subjectTerm) {
    const subjectRegex = new RegExp(subjectTerm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const matchingSubjects = await Subject.find({
      college_id: collegeId,
      $or: [{ name: subjectRegex }, { code: subjectRegex }],
    }).select("_id");
    const subjectIds = matchingSubjects.map((s) => s._id);

    const matchingSlots = subjectIds.length
      ? await TimetableSlot.find({
          college_id: collegeId,
          timetable_id: { $in: timetableIds },
          subject_id: { $in: subjectIds },
        }).select("_id")
      : [];
    const slotIds = matchingSlots.map((s) => s._id);

    const subjectConds = [
      { slot_id: { $in: slotIds } },
      { "extraSlot.subject_id": { $in: subjectIds } },
    ];
    if (searchSubject) {
      conditions.push({ $or: subjectConds });
    } else {
      conditions.push(...subjectConds);
    }
  }

  if (conditions.length === 0) return null;
  if (searchTeacher && searchSubject) {
    return { $and: conditions };
  }
  return { $or: conditions };
}

async function assertTeacherOwnsSlot(slotId, timetableId, teacherId, collegeId, isHod = false) {
  const slot = await TimetableSlot.findOne({
    _id: slotId,
    timetable_id: timetableId,
    college_id: collegeId,
  });
  if (!slot) {
    throw new AppError("Slot not found in timetable", 404, "SLOT_NOT_FOUND");
  }
  if (!isHod && (!slot.teacher_id || String(slot.teacher_id) !== String(teacherId))) {
    throw new AppError(
      "You can only request exceptions for your own scheduled classes",
      403,
      "SLOT_NOT_OWNED",
    );
  }
  return slot;
}

const EDITABLE_EXCEPTION_FIELDS = new Set([
  "reason",
  "rescheduledTo",
  "rescheduledSlotId",
  "extraSlot",
  "newRoom",
  "substituteTeacher",
  "notifyAffected",
  "notes",
  "attachments",
]);

const PROTECTED_EXCEPTION_FIELDS = new Set([
  "status",
  "approvedBy",
  "approvedAt",
  "rejectedBy",
  "rejectedAt",
  "withdrawnBy",
  "withdrawnAt",
  "createdBy",
  "timetable_id",
  "slot_id",
  "type",
  "exceptionDate",
  "isActive",
]);

const NON_EDITABLE_EXCEPTION_STATUSES = new Set([
  "APPROVED",
  "REJECTED",
  "WITHDRAWN",
  "COMPLETED",
]);

const LEGACY_TIMETABLE_EXCEPTION_UNIQUE_INDEX_NAME =
  "idx_exception_unique_pending_approved";

const TIMETABLE_EXCEPTION_UNIQUE_INDEX_NAME =
  "idx_exception_unique_pending_approved_v2";

function duplicateExceptionError() {
  return new AppError(
    "Duplicate timetable exception",
    409,
    "DUPLICATE_EXCEPTION",
  );
}

function isTimetableExceptionDuplicateError(error) {
  if (!error || error.code !== 11000) {
    return false;
  }

  if (
    error.indexName === TIMETABLE_EXCEPTION_UNIQUE_INDEX_NAME ||
    error.indexName === LEGACY_TIMETABLE_EXCEPTION_UNIQUE_INDEX_NAME
  ) {
    return true;
  }

  const keyPattern = error.keyPattern || {};

  return (
    keyPattern.college_id === 1 &&
    keyPattern.timetable_id === 1 &&
    keyPattern.slot_id === 1 &&
    keyPattern.exceptionDate === 1 &&
    keyPattern.type === 1
  );
}

function buildExceptionDuplicateQuery({
  collegeId,
  timetableId,
  slotId,
  exceptionDate,
  type,
  extraSlot,
}) {
  const query = {
    college_id: collegeId,
    timetable_id: timetableId,
    slot_id: slotId || null,
    exceptionDate: parseLocalDateSafe(exceptionDate),
    type,
    status: { $in: ["PENDING", "APPROVED"] },
    isActive: true,
  };
  if (type === "EXTRA" && extraSlot?.startTime) {
    query["extraSlot.startTime"] = extraSlot.startTime;
  }
  return query;
}

const CONFLICT_CHECKED_EXCEPTION_TYPES = new Set([
  "EXTRA",
  "TEACHER_CHANGE",
  "ROOM_CHANGE",
]);

async function validateExceptionSchedulingConflicts({
  type,
  exceptionDate,
  slotId,
  extraSlot,
  newRoom,
  substituteTeacher,
  collegeId,
  timetable,
  acceptedBulkItems = null,
  excludeExceptionId = null,
}) {
  if (!CONFLICT_CHECKED_EXCEPTION_TYPES.has(type)) {
    return null;
  }

  let startTime = null;
  let endTime = null;
  let teacherToCheck = null;
  let roomToCheck = null;

  if (type === "EXTRA" && extraSlot) {
    startTime = extraSlot.startTime || null;
    endTime = extraSlot.endTime || null;
    teacherToCheck = extraSlot.teacher_id || null;
    roomToCheck = extraSlot.room
      ? String(extraSlot.room).trim().toUpperCase()
      : null;
  } else if ((type === "TEACHER_CHANGE" || type === "ROOM_CHANGE") && slotId) {
    const slot = await TimetableSlot.findOne({
      _id: slotId,
      timetable_id: timetable._id,
      college_id: collegeId,
    });
    if (slot) {
      startTime = slot.startTime || null;
      endTime = slot.endTime || null;
    }
    if (type === "TEACHER_CHANGE") {
      teacherToCheck = substituteTeacher || null;
    } else if (type === "ROOM_CHANGE" && newRoom) {
      roomToCheck = String(newRoom).trim().toUpperCase();
    }
  }

  if (!startTime || !endTime || (!teacherToCheck && !roomToCheck)) {
    return null;
  }

  const bounds = getISTDayBounds(exceptionDate);
  if (!bounds) {
    return null;
  }

  const { istDateStr: dateKey, dayName, start, end } = bounds;

  if (teacherToCheck && Array.isArray(acceptedBulkItems)) {
    const bulkTeacherConflict = acceptedBulkItems.some(
      (item) =>
        item.dateKey === dateKey &&
        item.teacherId &&
        String(item.teacherId) === String(teacherToCheck) &&
        item.startTime < endTime &&
        item.endTime > startTime,
    );
    if (bulkTeacherConflict) {
      throw new AppError(
        "Teacher is already assigned to another class in this bulk request at this time",
        409,
        "TEACHER_CONFLICT",
      );
    }
  }

  if (roomToCheck && Array.isArray(acceptedBulkItems)) {
    const bulkRoomConflict = acceptedBulkItems.some(
      (item) =>
        item.dateKey === dateKey &&
        item.room &&
        item.room === roomToCheck &&
        item.startTime < endTime &&
        item.endTime > startTime,
    );
    if (bulkRoomConflict) {
      throw new AppError(
        `Room "${roomToCheck}" is already booked in this bulk request at this time`,
        409,
        "ROOM_CONFLICT",
      );
    }
  }

  const ttQuery = Timetable.find({
    college_id: collegeId,
    status: "PUBLISHED",
  });
  const activeTimetables = ttQuery
    ? (await (typeof ttQuery.select === "function"
        ? ttQuery.select("_id academicYear semester")
        : ttQuery)) || []
    : [];

  if (activeTimetables.length > 0) {
    const activeTimetableIds = activeTimetables.map((t) => t._id);
    const teacherContextTimetableIds = activeTimetables
      .filter(
        (t) =>
          (!timetable.academicYear ||
            t.academicYear === timetable.academicYear) &&
          (timetable.semester === undefined ||
            t.semester === timetable.semester),
      )
      .map((t) => t._id);

    const excQuery = TimetableException.find({
      college_id: collegeId,
      timetable_id: { $in: activeTimetableIds },
      exceptionDate: { $gte: start, $lt: end },
      type: { $in: ["EXTRA", "TEACHER_CHANGE", "ROOM_CHANGE", "CANCELLED"] },
      status: { $in: ["APPROVED", "COMPLETED"] },
      isActive: true,
      ...(excludeExceptionId ? { _id: { $ne: excludeExceptionId } } : {}),
    });
    const approvedExceptions = excQuery
      ? (await (typeof excQuery.populate === "function"
          ? excQuery.populate("slot_id", "startTime endTime")
          : excQuery)) || []
      : [];

    const activeTeacherChangeIds = new Set();
    const activeTeacherChangeSlotIds = new Set();
    const excludedTeacherSlotIds = new Set(slotId ? [String(slotId)] : []);
    const excludedRoomSlotIds = new Set(slotId ? [String(slotId)] : []);
    const cancelledTimetableIds = new Set();

    for (const exc of approvedExceptions) {
      const excSlotId = exc.slot_id
        ? String(exc.slot_id._id || exc.slot_id)
        : null;
      if (exc.type === "TEACHER_CHANGE" && exc.status === "APPROVED") {
        activeTeacherChangeIds.add(String(exc._id));
        if (excSlotId) {
          activeTeacherChangeSlotIds.add(excSlotId);
          excludedTeacherSlotIds.add(excSlotId);
        }
      } else if (exc.type === "ROOM_CHANGE" && exc.status === "APPROVED" && excSlotId) {
        excludedRoomSlotIds.add(excSlotId);
      }
    }

    for (const exc of approvedExceptions) {
      if (exc.type !== "CANCELLED") continue;
      const excSlotId = exc.slot_id
        ? String(exc.slot_id._id || exc.slot_id)
        : null;
      const reassignedId = exc.reassignedExceptionId
        ? String(exc.reassignedExceptionId._id || exc.reassignedExceptionId)
        : null;
      const hasActiveSubstitute =
        (reassignedId && activeTeacherChangeIds.has(reassignedId)) ||
        (excSlotId && activeTeacherChangeSlotIds.has(excSlotId));
      const isEffectiveCancelled =
        exc.status === "APPROVED" ||
        (exc.status === "COMPLETED" && Boolean(reassignedId));

      if (!isEffectiveCancelled || hasActiveSubstitute) continue;

      if (excSlotId) {
        excludedTeacherSlotIds.add(excSlotId);
        excludedRoomSlotIds.add(excSlotId);
      } else if (exc.timetable_id) {
        cancelledTimetableIds.add(String(exc.timetable_id));
      }
    }

    const effectiveTeacherTimetableIds = teacherContextTimetableIds.filter(
      (id) => !cancelledTimetableIds.has(String(id)),
    );
    const effectiveRoomTimetableIds = activeTimetableIds.filter(
      (id) => !cancelledTimetableIds.has(String(id)),
    );

    if (teacherToCheck && effectiveTeacherTimetableIds.length > 0) {
      const excludedTeacherSlots = [...excludedTeacherSlotIds];
      const slotTeacherConflict = await TimetableSlot.findOne({
        college_id: collegeId,
        timetable_id: { $in: effectiveTeacherTimetableIds },
        teacher_id: teacherToCheck,
        day: dayName,
        startTime: { $lt: endTime },
        endTime: { $gt: startTime },
        ...(excludedTeacherSlots.length > 0
          ? { _id: { $nin: excludedTeacherSlots } }
          : {}),
      });
      if (slotTeacherConflict) {
        throw new AppError(
          "Teacher is already assigned to another class at this time",
          409,
          "TEACHER_CONFLICT",
        );
      }
    }

    if (roomToCheck && effectiveRoomTimetableIds.length > 0) {
      const excludedRoomSlots = [...excludedRoomSlotIds];
      const slotRoomConflict = await TimetableSlot.findOne({
        college_id: collegeId,
        timetable_id: { $in: effectiveRoomTimetableIds },
        room: roomToCheck,
        day: dayName,
        startTime: { $lt: endTime },
        endTime: { $gt: startTime },
        ...(excludedRoomSlots.length > 0
          ? { _id: { $nin: excludedRoomSlots } }
          : {}),
      });
      if (slotRoomConflict) {
        throw new AppError(
          `Room "${roomToCheck}" is already booked at this time`,
          409,
          "ROOM_CONFLICT",
        );
      }
    }

    for (const exc of approvedExceptions) {
      if (exc.type === "CANCELLED") continue;
      const excStart =
        exc.type === "EXTRA"
          ? exc.extraSlot?.startTime
          : exc.slot_id?.startTime;
      const excEnd =
        exc.type === "EXTRA" ? exc.extraSlot?.endTime : exc.slot_id?.endTime;

      if (!excStart || !excEnd || !(excStart < endTime && excEnd > startTime)) {
        continue;
      }

      const excSlotId = exc.slot_id
        ? String(exc.slot_id._id || exc.slot_id)
        : null;
      const isSameSlot = slotId && excSlotId && excSlotId === String(slotId);

      if (teacherToCheck && !isSameSlot) {
        const excTeacherId =
          exc.type === "EXTRA"
            ? exc.extraSlot?.teacher_id
            : exc.type === "TEACHER_CHANGE"
              ? exc.substituteTeacher
              : null;
        if (excTeacherId && String(excTeacherId) === String(teacherToCheck)) {
          throw new AppError(
            "Teacher is already assigned to another class at this time",
            409,
            "TEACHER_CONFLICT",
          );
        }
      }

      if (roomToCheck && !isSameSlot) {
        const excRoom =
          exc.type === "EXTRA"
            ? exc.extraSlot?.room
            : exc.type === "ROOM_CHANGE"
              ? exc.newRoom
              : null;
        const normalizedExcRoom = excRoom
          ? String(excRoom).trim().toUpperCase()
          : null;
        if (normalizedExcRoom && normalizedExcRoom === roomToCheck) {
          throw new AppError(
            `Room "${roomToCheck}" is already booked at this time`,
            409,
            "ROOM_CONFLICT",
          );
        }
      }
    }
  }

  return {
    dateKey,
    startTime,
    endTime,
    teacherId: teacherToCheck ? String(teacherToCheck) : null,
    room: roomToCheck,
  };
}

/* =========================================================
   CREATE SINGLE EXCEPTION
   POST /api/timetable/:id/exceptions
========================================================= */
exports.createException = async (req, res, next) => {
  try {
    const { id: timetableId } = req.params;

    // 1️⃣ Validate timetable exists
    const timetable = await Timetable.findOne({
      _id: timetableId,
      college_id: req.college_id,
    });

    if (!timetable) {
      throw new AppError("Timetable not found", 404, "TIMETABLE_NOT_FOUND");
    }

    assertTimetableMutable(timetable, "exception");

    // 2️⃣ Resolve actor and enforce role/department permissions
    const actor = await resolveExceptionActor(req, timetable);
    const { teacher } = actor;

    // 3️⃣ Extract exception data from request
    const {
      slot_id,
      exceptionDate,
      type,
      reason,
      rescheduledTo,
      rescheduledSlotId,
      extraSlot,
      newRoom,
      substituteTeacher,
      notifyAffected,
      notes,
      requestGroupId,
    } = req.body;

    // 4️⃣ Validate required fields
    if (!exceptionDate || !type || !reason) {
      throw new AppError(
        "Missing required fields: exceptionDate, type, reason",
        400,
        "MISSING_FIELDS",
      );
    }

    await enforceExceptionCreationPolicy({
      type,
      slot_id,
      extraSlot,
      timetableId,
      collegeId: req.college_id,
      actor,
    });

    // 5️⃣ Validate type-specific requirements
    if (type === "EXTRA" && !extraSlot) {
      throw new AppError(
        "EXTRA exception requires extraSlot details",
        400,
        "INVALID_EXTRA",
      );
    }

    if (type === "RESCHEDULED" && !rescheduledTo) {
      throw new AppError(
        "RESCHEDULED exception requires rescheduledTo date",
        400,
        "INVALID_RESCHEDULE",
      );
    }

    // 6️⃣ Run conflict validation
    if (type === "RESCHEDULED") {
      const conflictDate = rescheduledTo;
      const teacherToCheck = substituteTeacher;
      const timeToCheck = null;

      if (teacherToCheck && timeToCheck) {
        const hasConflict =
          await exceptionValidationService.checkTeacherConflict(
            teacherToCheck,
            conflictDate,
            timeToCheck.start,
            timeToCheck.end,
            req.college_id,
            timetable.academicYear,
            timetable.semester,
          );

        if (hasConflict) {
          throw new AppError(
            "Teacher is already assigned to another class at this time",
            409,
            "TEACHER_CONFLICT",
          );
        }
      }
    }

    // 7️⃣ Validate exception references before save
    await validateExceptionReferences({
      type,
      substituteTeacher,
      extraSlot,
      rescheduledSlotId,
      collegeId: req.college_id,
      departmentId: timetable.department_id,
      timetableId,
      slotId: slot_id || null,
    });

    await validateExceptionSchedulingConflicts({
      type,
      exceptionDate,
      slotId: slot_id || null,
      extraSlot,
      newRoom,
      substituteTeacher,
      collegeId: req.college_id,
      timetable,
    });

    // 8️⃣ Check for duplicate exceptions
    const existingException = await TimetableException.findOne(
      buildExceptionDuplicateQuery({
        collegeId: req.college_id,
        timetableId,
        slotId: slot_id,
        exceptionDate,
        type,
        extraSlot,
      }),
    );

    if (existingException) {
      throw new AppError(
        `A ${type} exception already exists for this date`,
        409,
        "DUPLICATE_EXCEPTION",
      );
    }

    // 9️⃣ Create exception (authority-created exceptions apply directly as APPROVED)
    const initialStatus = actor.isAuthority ? "APPROVED" : "PENDING";
    let exception;
    try {
      exception = await TimetableException.create({
        college_id: req.college_id,
        timetable_id: timetableId,
        slot_id: slot_id || null,
        exceptionDate: parseLocalDateSafe(exceptionDate),
        type,
        status: initialStatus,
        ...(actor.isAuthority && {
          approvedBy: req.user.id,
          approvedAt: new Date(),
        }),
        reason,
        rescheduledTo: rescheduledTo ? parseLocalDateSafe(rescheduledTo) : null,
        rescheduledSlotId: rescheduledSlotId || null,
        extraSlot: extraSlot || null,
        newRoom: newRoom || null,
        substituteTeacher: substituteTeacher || null,
        createdBy: req.user.id,
        notifyAffected: notifyAffected !== false,
        notes: notes || null,
        requestGroupId: requestGroupId || null,
      });
    } catch (error) {
      if (isTimetableExceptionDuplicateError(error)) {
        throw duplicateExceptionError();
      }
      throw error;
    }

    // 🔟 Populate response
    const populatedException = await TimetableException.findById(exception._id)
      .populate({
        path: "slot_id",
        select: "day startTime endTime teacher_id",
        populate: {
          path: "subject_id",
          select: "name code"
        }
      })
      .populate("extraSlot.subject_id", "name code")
      .populate("extraSlot.teacher_id", "name")
      .populate("substituteTeacher", "name")
      .populate("createdBy", "name email");

    // 🗑️ Invalidate cache for this timetable
    scheduleCache.invalidateTimetable(timetableId);

    // 🔔 NOTIFICATION: Notify HOD only when a teacher submits a PENDING request
    if (!actor.isAuthority) {
      (async () => {
        try {
          const Department = require("../models/department.model");
          const hodDepartment = await Department.findOne({
            _id: timetable.department_id,
            college_id: req.college_id,
          });
          if (hodDepartment && hodDepartment.hod_id) {
            const hodUser = await Teacher.findOne({
              _id: hodDepartment.hod_id,
            }).populate("user_id", "_id");
            if (hodUser && hodUser.user_id) {
              const teacherName = (teacher?.name || req.user.name || "A teacher").trim();
              const exceptionType = exception.type || type || "TIMETABLE";
              const dateObj = exception.exceptionDate ? new Date(exception.exceptionDate) : (exceptionDate ? new Date(exceptionDate) : null);
              const formattedDate = dateObj && !isNaN(dateObj.getTime())
                ? dateObj.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
                : "the scheduled date";
              await Notification.create({
                college_id: req.college_id,
                createdBy: req.user.id,
                createdByRole: "TEACHER",
                target: "INDIVIDUAL",
                target_users: [hodUser.user_id._id],
                targetRoles: ["HOD"],
                title: "New Timetable Exception Request",
                message: `${teacherName} has requested a ${exceptionType} exception for ${formattedDate}. Approval required.`,
                type: "ACADEMIC",
                actionUrl: "/hod/exception-approvals",
              });
            }
          }
        } catch (notifErr) {
          console.error("Failed to send HOD notification for exception:", notifErr.message);
        }
      })();
    }

    // 📋 AUDIT LOG: Log exception creation
    (async () => {
      try {
        await AuditLog.create({
          collegeId: req.college_id,
          userId: req.user.id,
          userEmail: req.user.email,
          userRole: req.user.role,
          action: "TIMETABLE_EXCEPTION_CREATED",
          resourceType: "TimetableException",
          resourceId: exception._id,
          ipAddress: req.ip || req.connection?.remoteAddress || "unknown",
          userAgent: req.get("user-agent"),
          endpoint: req.originalUrl,
          method: req.method,
          statusCode: 201,
          newValues: {
            timetableId: timetableId,
            type: type,
            status: initialStatus,
            exceptionDate: exceptionDate,
          },
        });
      } catch (auditErr) {
        console.error("Audit log failed for exception creation:", auditErr.message);
      }
    })();

    ApiResponse.created(
      res,
      { exception: populatedException },
      actor.isAuthority
        ? "Exception approved and applied to timetable"
        : "Exception request submitted for HOD approval",
    );
  } catch (error) {
    next(error);
  }
};

/* =========================================================
   CREATE BULK EXCEPTIONS
   POST /api/timetable/:id/exceptions/bulk
========================================================= */
exports.createBulkExceptions = async (req, res, next) => {
  try {
    const { id: timetableId } = req.params;
    const { exceptions, requestGroupId: batchGroupId } = req.body;

    // 1️⃣ Validate timetable
    const timetable = await Timetable.findOne({
      _id: timetableId,
      college_id: req.college_id,
    });

    if (!timetable) {
      throw new AppError("Timetable not found", 404, "TIMETABLE_NOT_FOUND");
    }

    assertTimetableMutable(timetable, "exception");

    // 2️⃣ Resolve actor and enforce role/department permissions
    const actor = await resolveExceptionActor(req, timetable);
    const { teacher } = actor;

    // 3️⃣ Validate input
    if (!Array.isArray(exceptions) || exceptions.length === 0) {
      throw new AppError(
        "exceptions must be a non-empty array",
        400,
        "INVALID_INPUT",
      );
    }

    if (exceptions.length > 100) {
      throw new AppError(
        "Maximum 100 exceptions per bulk request",
        400,
        "TOO_MANY_EXCEPTIONS",
      );
    }

    // 4️⃣ Process each exception
    const results = {
      success: [],
      failed: [],
    };
    const acceptedBulkItems = [];

    for (const exc of exceptions) {
      try {
        const {
          slot_id,
          exceptionDate,
          type,
          reason,
          rescheduledTo,
          extraSlot,
          newRoom,
          substituteTeacher,
          notes,
        } = exc;

        // Skip if missing required fields
        if (!exceptionDate || !type || !reason) {
          results.failed.push({
            exception: exc,
            error: "Missing required fields",
          });
          continue;
        }

        await enforceExceptionCreationPolicy({
          type,
          slot_id,
          extraSlot,
          timetableId,
          collegeId: req.college_id,
          actor,
        });

        const existing = await TimetableException.findOne(
          buildExceptionDuplicateQuery({
            collegeId: req.college_id,
            timetableId,
            slotId: slot_id,
            exceptionDate,
            type,
            extraSlot,
          }),
        );

        if (existing) {
          results.failed.push({
            exception: exc,
            error: "Duplicate exception",
          });
          continue;
        }

        // 4️⃣ Validate exception references before save
        await validateExceptionReferences({
          type: exc.type,
          substituteTeacher: exc.substituteTeacher,
          extraSlot: exc.extraSlot,
          rescheduledSlotId: exc.rescheduledSlotId,
          collegeId: req.college_id,
          departmentId: timetable.department_id,
          timetableId,
          slotId: (exc.slot_id || null),
        });

        const conflictSummary = await validateExceptionSchedulingConflicts({
          type: exc.type,
          exceptionDate: exc.exceptionDate,
          slotId: exc.slot_id || null,
          extraSlot: exc.extraSlot,
          newRoom: exc.newRoom,
          substituteTeacher: exc.substituteTeacher,
          collegeId: req.college_id,
          timetable,
          acceptedBulkItems,
        });

        const initialStatus = actor.isAuthority ? "APPROVED" : "PENDING";
        let exception;
        try {
          exception = await TimetableException.create({
            college_id: req.college_id,
            timetable_id: timetableId,
            slot_id: exc.slot_id || null,
            exceptionDate: parseLocalDateSafe(exc.exceptionDate),
            type: exc.type,
            status: initialStatus,
            ...(actor.isAuthority && {
              approvedBy: req.user.id,
              approvedAt: new Date(),
            }),
            reason: exc.reason,
            rescheduledTo: exc.rescheduledTo ? parseLocalDateSafe(exc.rescheduledTo) : null,
            extraSlot: exc.extraSlot || null,
            newRoom: exc.newRoom || null,
            substituteTeacher: exc.substituteTeacher || null,
            createdBy: req.user.id,
            notifyAffected: true,
            notes: exc.notes || null,
            requestGroupId: exc.requestGroupId || batchGroupId || null,
          });
        } catch (error) {
          if (isTimetableExceptionDuplicateError(error)) {
            results.failed.push({
              exception: exc,
              error: "DUPLICATE_EXCEPTION",
            });
            continue;
          }
          throw error;
        }

        if (conflictSummary) {
          acceptedBulkItems.push(conflictSummary);
        }

        // 🔔 NOTIFICATION: Notify HOD only for regular teacher PENDING requests
        if (!actor.isAuthority) {
          (async () => {
            try {
              const Department = require("../models/department.model");
              for (const createdExc of [exception]) {
                const hodDept = await Department.findOne({
                  _id: timetable.department_id,
                  college_id: req.college_id,
                });
                if (hodDept && hodDept.hod_id) {
                  const hodUser = await Teacher.findOne({
                    _id: hodDept.hod_id,
                  }).populate("user_id", "_id");
                  if (hodUser && hodUser.user_id) {
                    const teacherName = (teacher?.name || req.user.name || "A teacher").trim();
                    const exceptionType = createdExc.type || "TIMETABLE";
                    const dateObj = createdExc.exceptionDate ? new Date(createdExc.exceptionDate) : null;
                    const formattedDate = dateObj && !isNaN(dateObj.getTime())
                      ? dateObj.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
                      : "the scheduled date";
                    await Notification.create({
                      college_id: req.college_id,
                      createdBy: req.user.id,
                      createdByRole: "TEACHER",
                      target: "INDIVIDUAL",
                      target_users: [hodUser.user_id._id],
                      targetRoles: ["HOD"],
                      title: "New Timetable Exception Request",
                      message: `${teacherName} has requested a ${exceptionType} exception for ${formattedDate}. Approval required.`,
                      type: "ACADEMIC",
                      actionUrl: "/hod/exception-approvals",
                    });
                  }
                }
              }
            } catch (notifErr) {
              console.error("Bulk exception HOD notification failed:", notifErr.message);
            }
          })();
        }

        // 📋 AUDIT LOG: Log exception creation
        (async () => {
          try {
            await AuditLog.create({
              collegeId: req.college_id,
              userId: req.user.id,
              userEmail: req.user.email,
              userRole: req.user.role,
              action: "TIMETABLE_EXCEPTION_CREATED",
              resourceType: "TimetableException",
              resourceId: exception._id,
              ipAddress: req.ip || req.connection?.remoteAddress || "unknown",
              userAgent: req.get("user-agent"),
              endpoint: req.originalUrl,
              method: req.method,
              statusCode: 201,
              newValues: {
                timetableId: timetableId,
                type: type,
                status: initialStatus,
                exceptionDate: exceptionDate,
              },
            });
          } catch (auditErr) {
            console.error("Audit log failed for bulk exception creation:", auditErr.message);
          }
        })();

        results.success.push(exception._id);
      } catch (err) {
        results.failed.push({
          exception: exc,
          error: err.message,
        });
      }
    }

    if (results.success.length > 0) {
      scheduleCache.invalidateTimetable(timetableId);
    }

    ApiResponse.created(
      res,
      {
        total: exceptions.length,
        successCount: results.success.length,
        failedCount: results.failed.length,
        successIds: results.success,
        failures: results.failed,
      },
      `Bulk exception creation: ${results.success.length} succeeded, ${results.failed.length} failed`,
    );
  } catch (error) {
    next(error);
  }
};

/* =========================================================
   GET EXCEPTIONS FOR TIMETABLE
   GET /api/timetable/:id/exceptions
========================================================= */
exports.getExceptions = async (req, res, next) => {
  try {
    const { id: timetableId } = req.params;
    const {
      startDate,
      endDate,
      type,
      status,
      slot_id,
      page = 1,
      limit = 50,
    } = req.query;

    // 1️⃣ Validate timetable
    const timetable = await Timetable.findOne({
      _id: timetableId,
      college_id: req.college_id,
    });

    if (!timetable) {
      throw new AppError("Timetable not found", 404, "TIMETABLE_NOT_FOUND");
    }

    // 2️⃣ Check access (teacher, HOD, student, principal, exam coordinator, or college admin)
    const allowedRoles = [
      "TEACHER",
      "HOD",
      "STUDENT",
      "PRINCIPAL",
      "EXAM_COORDINATOR",
      "COLLEGE_ADMIN",
    ];
    if (!allowedRoles.includes(req.user.role)) {
      throw new AppError("Unauthorized access", 403, "UNAUTHORIZED");
    }

    // 3️⃣ Build query
    const query = {
      timetable_id: timetableId,
      college_id: req.college_id,
      isActive: true,
    };

    if (req.user.role === "TEACHER") {
      query.createdBy = req.user.id;
    }

    // Filter by date range
    if (startDate || endDate) {
      query.exceptionDate = {};
      if (startDate) query.exceptionDate.$gte = new Date(startDate);
      if (endDate) query.exceptionDate.$lte = new Date(endDate);
    }

    // Filter by type
    if (type) {
      query.type = type;
    }

    // Filter by status
    if (status) {
      query.status = status;
    }

    // Filter by slot
    if (slot_id) {
      query.slot_id = slot_id;
    }

    // 4️️ Execute query with pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);
    const exceptions = await TimetableException.find(query)
      .populate("timetable_id", "name semester academicYear course_id")
      .populate({
        path: "slot_id",
        select: "day startTime endTime teacher_id",
        populate: {
          path: "subject_id",
          select: "name code"
        }
      })
      .populate("extraSlot.subject_id", "name code")
      .populate("extraSlot.teacher_id", "name")
      .populate("substituteTeacher", "name")
      .populate("rescheduledSlotId", "day startTime endTime")
      .populate({
        path: "reassignedExceptionId",
        select: "type status substituteTeacher reason",
        populate: {
          path: "substituteTeacher",
          select: "name",
        },
      })
      .populate("createdBy", "name email")
      .populate("approvedBy", "name")
      .populate("rejectedBy", "name email")
      .populate("withdrawnBy", "name email")
      .sort({ exceptionDate: 1, type: 1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await TimetableException.countDocuments(query);

    ApiResponse.success(
      res,
      {
        exceptions,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total,
          totalPages: Math.ceil(total / parseInt(limit)),
        },
      },
      "Exceptions fetched successfully",
    );
  } catch (error) {
    next(error);
  }
};

/* =========================================================
   UPDATE EXCEPTION
   PUT /api/timetable/exceptions/:exceptionId
========================================================= */
exports.updateException = async (req, res, next) => {
  try {
    const { exceptionId } = req.params;
    const updateData = req.body;

    if (
      !updateData ||
      Array.isArray(updateData) ||
      typeof updateData !== "object"
    ) {
      throw new AppError(
        "Request body must be a JSON object",
        400,
        "INVALID_INPUT",
      );
    }

    const requestedFields = Object.keys(updateData);
    if (requestedFields.length === 0) {
      throw new AppError("No update fields provided", 400, "INVALID_INPUT");
    }

    const blockedFields = requestedFields.filter((field) => {
      if (field.startsWith("$")) return true;
      return (
        PROTECTED_EXCEPTION_FIELDS.has(field) ||
        !EDITABLE_EXCEPTION_FIELDS.has(field)
      );
    });

    if (blockedFields.length > 0) {
      throw new AppError(
        `Cannot update protected or unsupported fields: ${blockedFields.join(", ")}`,
        400,
        "INVALID_UPDATE_FIELD",
      );
    }

    const sanitizedUpdate = {};

    if (Object.prototype.hasOwnProperty.call(updateData, "reason")) {
      sanitizedUpdate.reason = String(updateData.reason).trim();
      if (!sanitizedUpdate.reason) {
        throw new AppError("reason is required", 400, "MISSING_REASON");
      }
    }

    if (Object.prototype.hasOwnProperty.call(updateData, "rescheduledTo")) {
      sanitizedUpdate.rescheduledTo = updateData.rescheduledTo
        ? parseLocalDateSafe(updateData.rescheduledTo)
        : null;
    }

    if (Object.prototype.hasOwnProperty.call(updateData, "rescheduledSlotId")) {
      sanitizedUpdate.rescheduledSlotId = updateData.rescheduledSlotId || null;
    }

    if (Object.prototype.hasOwnProperty.call(updateData, "extraSlot")) {
      sanitizedUpdate.extraSlot = updateData.extraSlot || null;
    }

    if (Object.prototype.hasOwnProperty.call(updateData, "newRoom")) {
      sanitizedUpdate.newRoom = updateData.newRoom || null;
    }

    if (Object.prototype.hasOwnProperty.call(updateData, "substituteTeacher")) {
      sanitizedUpdate.substituteTeacher = updateData.substituteTeacher || null;
    }

    if (Object.prototype.hasOwnProperty.call(updateData, "notifyAffected")) {
      sanitizedUpdate.notifyAffected = updateData.notifyAffected === true;
    }

    if (Object.prototype.hasOwnProperty.call(updateData, "notes")) {
      sanitizedUpdate.notes = updateData.notes
        ? String(updateData.notes).trim()
        : null;
    }

    if (Object.prototype.hasOwnProperty.call(updateData, "attachments")) {
      if (!Array.isArray(updateData.attachments)) {
        throw new AppError(
          "attachments must be an array",
          400,
          "INVALID_ATTACHMENTS",
        );
      }
      sanitizedUpdate.attachments = updateData.attachments.map((attachment) =>
        String(attachment),
      );
    }

    // 1️⃣ Find exception
    const exception = await TimetableException.findOne({
      _id: exceptionId,
      college_id: req.college_id,
    });

    if (!exception) {
      throw new AppError("Exception not found", 404, "EXCEPTION_NOT_FOUND");
    }

    // 2️⃣ Verify HOD
    const timetable = await Timetable.findOne({
      _id: exception.timetable_id,
      college_id: req.college_id,
    });
    if (!timetable) {
      throw new AppError("Timetable not found", 404, "TIMETABLE_NOT_FOUND");
    }

    assertTimetableMutable(timetable, "exception");

    const teacher = await teacherService.getTeacherWithValidation(
      req.user.id,
      req.college_id,
      true,
    );

    const { isHOD = false } =
      (await teacherService.getHODStatus(teacher, req.college_id)) || {};

    if (
      !isHOD ||
      teacher.department_id.toString() !== timetable.department_id.toString()
    ) {
      throw new AppError(
        "Access denied: Only HOD can update exceptions",
        403,
        "HOD_ONLY",
      );
    }

    if (NON_EDITABLE_EXCEPTION_STATUSES.has(exception.status)) {
      throw new AppError(
        "Exception has already been processed",
        409,
        "EXCEPTION_ALREADY_PROCESSED",
      );
    }

    if (exception.status !== "PENDING") {
      throw new AppError(
        "Exception has already been processed",
        409,
        "EXCEPTION_ALREADY_PROCESSED",
      );
    }

    if (
      Object.prototype.hasOwnProperty.call(sanitizedUpdate, "rescheduledTo") &&
      (!sanitizedUpdate.rescheduledTo ||
        Number.isNaN(sanitizedUpdate.rescheduledTo.getTime()))
    ) {
      throw new AppError(
        "rescheduledTo must be a valid date",
        400,
        "INVALID_RESCHEDULE",
      );
    }

    if (
      exception.type === "RESCHEDULED" &&
      Object.prototype.hasOwnProperty.call(sanitizedUpdate, "rescheduledTo") &&
      !sanitizedUpdate.rescheduledTo
    ) {
      throw new AppError(
        "RESCHEDULED exception requires rescheduledTo date",
        400,
        "INVALID_RESCHEDULE",
      );
    }

    await validateExceptionReferences({
      type: exception.type,
      substituteTeacher: sanitizedUpdate.substituteTeacher,
      extraSlot: sanitizedUpdate.extraSlot,
      rescheduledSlotId: sanitizedUpdate.rescheduledSlotId,
      collegeId: req.college_id,
      departmentId: timetable.department_id,
      timetableId: exception.timetable_id,
      slotId: exception.slot_id,
    });

    if (
      exception.type === "ROOM_CHANGE" &&
      Object.prototype.hasOwnProperty.call(sanitizedUpdate, "newRoom") &&
      !sanitizedUpdate.newRoom
    ) {
      throw new AppError(
        "ROOM_CHANGE exception requires newRoom",
        400,
        "INVALID_ROOM_CHANGE",
      );
    }

    if (
      exception.type === "TEACHER_CHANGE" &&
      Object.prototype.hasOwnProperty.call(
        sanitizedUpdate,
        "substituteTeacher",
      ) &&
      !sanitizedUpdate.substituteTeacher
    ) {
      throw new AppError(
        "TEACHER_CHANGE exception requires substituteTeacher",
        400,
        "INVALID_TEACHER_CHANGE",
      );
    }

    const updatedException = await TimetableException.findOneAndUpdate(
      {
        _id: exceptionId,
        college_id: req.college_id,
        status: "PENDING",
        isActive: true,
      },
      { $set: sanitizedUpdate },
      { new: true, runValidators: true },
    )
      .populate({
        path: "slot_id",
        select: "day startTime endTime teacher_id",
        populate: {
          path: "subject_id",
          select: "name code"
        }
      })
      .populate("extraSlot.subject_id", "name code")
      .populate("extraSlot.teacher_id", "name")
      .populate("substituteTeacher", "name")
      .populate("createdBy", "name email");

    if (!updatedException) {
      throw new AppError(
        "Exception has already been processed",
        409,
        "EXCEPTION_ALREADY_PROCESSED",
      );
    }

    // 🗑️ Invalidate cache for this timetable
    scheduleCache.invalidateTimetable(timetable._id);

    const changedFields = Object.keys(sanitizedUpdate);
    const oldValues = {};
    changedFields.forEach((field) => {
      oldValues[field] = exception.get(field);
    });

    (async () => {
      try {
        await AuditLog.create({
          collegeId: req.college_id,
          userId: req.user.id,
          userEmail: req.user.email,
          userRole: req.user.role,
          action: "TIMETABLE_EXCEPTION_UPDATED",
          resourceType: "TimetableException",
          resourceId: updatedException._id,
          ipAddress: req.ip || req.connection?.remoteAddress || "unknown",
          userAgent: req.get("user-agent"),
          endpoint: req.originalUrl,
          method: req.method,
          statusCode: 200,
          oldValues,
          newValues: sanitizedUpdate,
          metadata: {
            timetableId: timetable._id,
            exceptionId: exception._id,
            previousStatus: exception.status,
            newStatus: updatedException.status,
            changedFields,
          },
        });
      } catch (auditErr) {
        console.error("Audit log failed for exception update:", auditErr.message);
      }
    })();

    ApiResponse.success(
      res,
      { exception: updatedException },
      "Exception updated successfully",
    );
  } catch (error) {
    next(error);
  }
};

/* =========================================================
   WITHDRAW EXCEPTION
   PUT /api/timetable/exceptions/:exceptionId/withdraw
========================================================= */
exports.withdrawException = async (req, res, next) => {
  try {
    const { exceptionId } = req.params;
    const { withdrawalReason } = req.body;

    if (!["TEACHER", "HOD", "COLLEGE_ADMIN", "PRINCIPAL"].includes(req.user.role)) {
      throw new AppError(
        "Only teachers or academic authorities can withdraw exception requests",
        403,
        "UNAUTHORIZED_ROLE",
      );
    }

    // 1️⃣ Find own exception for auth and existence checks
    const exception = await TimetableException.findOne({
      _id: exceptionId,
      college_id: req.college_id,
      isActive: true,
    });

    if (!exception) {
      throw new AppError("Exception not found", 404, "EXCEPTION_NOT_FOUND");
    }

    if (exception.createdBy && exception.createdBy.toString() !== req.user.id.toString()) {
      throw new AppError(
        "Access denied: You can only withdraw your own requests",
        403,
        "NOT_CREATOR",
      );
    }

    // 2️⃣ Verify timetable lifecycle integrity
    const timetable = await Timetable.findOne({
      _id: exception.timetable_id,
      college_id: req.college_id,
    });

    if (!timetable) {
      throw new AppError("Timetable not found", 404, "TIMETABLE_NOT_FOUND");
    }

    assertTimetableMutable(timetable, "exception");

    // 3️ Perform atomic state transition WITHDRAWN
    const withdrawnException = await TimetableException.findOneAndUpdate(
      { _id: exceptionId, college_id: req.college_id, status: "PENDING" },
      {
        $set: {
          status: "WITHDRAWN",
          withdrawnBy: req.user.id,
          withdrawnAt: new Date(),
          withdrawalReason: withdrawalReason?.trim() || "No reason provided",
        },
      },
      { new: true },
    );

    if (!withdrawnException) {
      throw new AppError(
        "Exception has already been processed",
        409,
        "EXCEPTION_ALREADY_PROCESSED",
      );
    }

    // 4️ Populate response
    const populatedException = await TimetableException.findById(withdrawnException._id)
      .populate({
        path: "slot_id",
        select: "day startTime endTime teacher_id",
        populate: {
          path: "subject_id",
          select: "name code"
        }
      })
      .populate("extraSlot.subject_id", "name code")
      .populate("extraSlot.teacher_id", "name")
      .populate("substituteTeacher", "name")
      .populate("createdBy", "name email")
      .populate("withdrawnBy", "name email");

    // 🗑️ Invalidate cache for this timetable
    scheduleCache.invalidateTimetable(timetable._id);

    // 🔔 NOTIFICATION: Notify HOD of the department
    (async () => {
      try {
        const Department = require("../models/department.model");
        const hodDepartment = await Department.findOne({
          _id: timetable.department_id,
          college_id: req.college_id,
        });
        if (hodDepartment && hodDepartment.hod_id) {
          const hodUser = await Teacher.findOne({
            _id: hodDepartment.hod_id,
          }).populate("user_id", "name _id");
          if (hodUser && hodUser.user_id) {
            const teacherName = (req.user.name || "A teacher").trim();
            const exceptionDateStr = withdrawnException.exceptionDate
              ? withdrawnException.exceptionDate.toLocaleDateString("en-GB", {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                })
              : "unknown date";
            const exceptionType = withdrawnException.type || "TIMETABLE";
            const withdrawalReason =
              (withdrawnException.withdrawalReason || "No reason provided").trim();

            await Notification.create({
              college_id: req.college_id,
              createdBy: req.user.id,
              createdByRole: "TEACHER",
              target: "INDIVIDUAL",
              target_users: [hodUser.user_id._id],
              targetRoles: ["HOD"],
              title: "Timetable Exception Request Withdrawn",
              message: `${teacherName} withdrew a ${exceptionType} request for ${exceptionDateStr}. Reason: ${withdrawalReason}`,
              type: "ACADEMIC",
              actionUrl: "/hod/exception-approvals",
            });
          }
        }
      } catch (notifErr) {
        console.error("Failed to send withdrawal notification:", notifErr.message);
      }
    })();

    // 📋 AUDIT LOG: Log exception withdrawal
    (async () => {
      try {
        await AuditLog.create({
          collegeId: req.college_id,
          userId: req.user.id,
          userEmail: req.user.email,
          userRole: req.user.role,
          action: "TIMETABLE_EXCEPTION_WITHDRAWN",
          resourceType: "TimetableException",
          resourceId: withdrawnException._id,
          ipAddress: req.ip || req.connection?.remoteAddress || "unknown",
          userAgent: req.get("user-agent"),
          endpoint: req.originalUrl,
          method: req.method,
          statusCode: 200,
          oldValues: { status: "PENDING" },
          newValues: {
            status: "WITHDRAWN",
            withdrawalReason: withdrawnException.withdrawalReason,
          },
          metadata: {
            timetableId: timetable._id,
            exceptionDate: withdrawnException.exceptionDate,
            type: withdrawnException.type,
          },
        });
      } catch (auditErr) {
        console.error("Audit log failed for exception withdrawal:", auditErr.message);
      }
    })();

    ApiResponse.success(
      res,
      { exception: populatedException },
      "Exception request withdrawn successfully",
    );
  } catch (error) {
    next(error);
  }
};

/* =========================================================
   DELETE EXCEPTION
   DELETE /api/timetable/exceptions/:exceptionId
========================================================= */
exports.deleteException = async (req, res, next) => {
  try {
    const { exceptionId } = req.params;

    // 1️⃣ Find exception
    const exception = await TimetableException.findOne({
      _id: exceptionId,
      college_id: req.college_id,
    });

    if (!exception) {
      throw new AppError("Exception not found", 404, "EXCEPTION_NOT_FOUND");
    }

    // 2️⃣ Verify HOD
    const timetable = await Timetable.findOne({
      _id: exception.timetable_id,
      college_id: req.college_id,
    });
    if (!timetable) {
      throw new AppError("Timetable not found", 404, "TIMETABLE_NOT_FOUND");
    }

    assertTimetableMutable(timetable, "exception");

    const teacher = await teacherService.getTeacherWithValidation(
      req.user.id,
      req.college_id,
      true,
    );

    const { isHOD = false } =
      (await teacherService.getHODStatus(teacher, req.college_id)) || {};

    if (
      !isHOD ||
      teacher.department_id.toString() !== timetable.department_id.toString()
    ) {
      throw new AppError(
        "Access denied: Only HOD can delete exceptions",
        403,
        "HOD_ONLY",
      );
    }

    // 3️⃣ Soft delete (set isActive = false)
    const exceptionSnapshot = exception.toObject();
    exception.isActive = false;
    await exception.save();

    // If deleting a substitute TEACHER_CHANGE exception, revert its linked COMPLETED CANCELLED exception back to APPROVED
    if (exception.type === "TEACHER_CHANGE") {
      await TimetableException.updateMany(
        {
          college_id: req.college_id,
          timetable_id: timetable._id,
          reassignedExceptionId: exception._id,
          type: "CANCELLED",
          status: "COMPLETED",
          isActive: true,
        },
        {
          $set: {
            status: "APPROVED",
            reassignedExceptionId: null,
          },
        },
      );
    }

    // 🗑️ Invalidate cache for this timetable
    scheduleCache.invalidateTimetable(timetable._id);

    (async () => {
      try {
        await AuditLog.create({
          collegeId: req.college_id,
          userId: req.user.id,
          userEmail: req.user.email,
          userRole: req.user.role,
          action: "TIMETABLE_EXCEPTION_DELETED",
          resourceType: "TimetableException",
          resourceId: exception._id,
          ipAddress: req.ip || req.connection?.remoteAddress || "unknown",
          userAgent: req.get("user-agent"),
          endpoint: req.originalUrl,
          method: req.method,
          statusCode: 200,
          oldValues: {
            exceptionId: exception._id,
            timetableId: exception.timetable_id,
            slotId: exception.slot_id,
            exceptionDate: exception.exceptionDate,
            type: exception.type,
            status: exception.status,
            reason: exception.reason,
            createdBy: exception.createdBy,
            createdAt: exception.createdAt,
            rescheduledTo: exception.rescheduledTo,
            rescheduledSlotId: exception.rescheduledSlotId,
            extraSlot: exception.extraSlot,
            newRoom: exception.newRoom,
            substituteTeacher: exception.substituteTeacher,
            notifyAffected: exception.notifyAffected,
            notes: exception.notes,
            attachments: exception.attachments,
          },
          metadata: {
            timetableId: timetable._id,
            exceptionId: exception._id,
            deletedBy: req.user.id,
            deletedAt: new Date(),
            previousStatus: exception.status,
          },
        });
      } catch (auditErr) {
        console.error("Audit log failed for exception deletion:", auditErr.message);
      }
    })();

    ApiResponse.success(res, null, "Exception deleted successfully");
  } catch (error) {
    next(error);
  }
};

/* =========================================================
   APPROVE EXCEPTION
   PUT /api/timetable/exceptions/:exceptionId/approve
   ========================================================= */
exports.approveException = async (req, res, next) => {
  try {
    const { exceptionId } = req.params;

    // 1️⃣ Fetch exception without status filter (for timetable/self checks)
    const exception = await TimetableException.findOne({
      _id: exceptionId,
      college_id: req.college_id,
      isActive: true,
    });

    if (!exception) {
      throw new AppError("Exception not found", 404, "EXCEPTION_NOT_FOUND");
    }

    // 2️⃣ Verify HOD and timetable
    const timetable = await Timetable.findOne({
      _id: exception.timetable_id,
      college_id: req.college_id,
    });
    if (!timetable) {
      throw new AppError("Timetable not found", 404, "TIMETABLE_NOT_FOUND");
    }

    assertTimetableMutable(timetable, "exception");

    const teacher = await teacherService.getTeacherWithValidation(
      req.user.id,
      req.college_id,
      true,
    );

    const { isHOD = false } =
      (await teacherService.getHODStatus(teacher, req.college_id)) || {};

    if (!isHOD || teacher.department_id.toString() !== timetable.department_id.toString()) {
      throw new AppError(
        "Access denied: Only HOD can approve exceptions",
        403,
        "HOD_ONLY",
      );
    }

    // 🔒 SECURITY: Prevent HOD from approving own request
    if (exception.createdBy && exception.createdBy.toString() === req.user.id.toString()) {
      throw new AppError(
        "Cannot approve your own exception request. Please ask another HOD to approve.",
        403,
        "SELF_APPROVAL_NOT_ALLOWED",
      );
    }

    // 4️ Revalidate all business references before transition
    await validateExceptionForApproval(exceptionId, req.college_id);

    await validateExceptionSchedulingConflicts({
      type: exception.type,
      exceptionDate: exception.exceptionDate,
      slotId: exception.slot_id || null,
      extraSlot: exception.extraSlot,
      newRoom: exception.newRoom,
      substituteTeacher: exception.substituteTeacher,
      collegeId: req.college_id,
      timetable,
      excludeExceptionId: exception._id,
    });

    const existingDuplicateException = await TimetableException.findOne({
      _id: { $ne: exceptionId },
      college_id: req.college_id,
      timetable_id: exception.timetable_id,
      slot_id: exception.slot_id || null,
      exceptionDate: exception.exceptionDate,
      type: exception.type,
      status: { $in: ["PENDING", "APPROVED"] },
      isActive: true,
    });

    if (existingDuplicateException) {
      throw duplicateExceptionError();
    }

    if (
      exception.slot_id &&
      ["CANCELLED", "TEACHER_CHANGE"].includes(exception.type)
    ) {
      const conflictingType =
        exception.type === "CANCELLED" ? "TEACHER_CHANGE" : "CANCELLED";
      const crossTypeConflict = await TimetableException.findOne({
        _id: { $ne: exceptionId },
        college_id: req.college_id,
        timetable_id: exception.timetable_id,
        slot_id: exception.slot_id,
        exceptionDate: exception.exceptionDate,
        type: conflictingType,
        status: "APPROVED",
        isActive: true,
      });
      if (crossTypeConflict) {
        throw new AppError(
          `An approved ${conflictingType} exception already exists for this slot on this date`,
          409,
          "CONFLICTING_EXCEPTION_EXISTS",
        );
      }
    }

    // 5️⃣ Perform atomic state transition APPROVED
    let approvedException;
    try {
      approvedException = await TimetableException.findOneAndUpdate(
        { _id: exceptionId, college_id: req.college_id, status: "PENDING" },
        {
          $set: {
            status: "APPROVED",
            approvedBy: req.user.id,
            approvedAt: new Date(),
          },
        },
        { new: true },
      );
    } catch (error) {
      if (isTimetableExceptionDuplicateError(error)) {
        throw duplicateExceptionError();
      }
      throw error;
    }

    if (!approvedException) {
      throw new AppError(
        "Exception has already been processed",
        409,
        "EXCEPTION_ALREADY_PROCESSED",
      );
    }

    // 🗑️ Invalidate cache for this timetable
    scheduleCache.invalidateTimetable(timetable._id);

    // 🔔 NOTIFICATION: Notify request creator
    (async () => {
      try {
        if (approvedException.createdBy) {
          await Notification.create({
            college_id: req.college_id,
            createdBy: req.user.id,
            createdByRole: "HOD",
            target: "INDIVIDUAL",
            target_users: [approvedException.createdBy],
            targetRoles: ["TEACHER", "HOD"],
            title: "Timetable Exception Approved",
            message: "Your timetable exception request has been approved.",
            type: "ACADEMIC",
            actionUrl: "/timetable/exceptions",
          });
        }
      } catch (notifErr) {
        console.error("Failed to send approval notification:", notifErr.message);
      }
    })();

    // 🔔 NOTIFICATION: Notify affected users (teachers + students) if notifyAffected is set
    (async () => {
      try {
        if (!approvedException.notifyAffected || approvedException.notificationsSent) return;

        const fullTimetable = await Timetable.findById(approvedException.timetable_id)
          .select("course_id department_id semester division")
          .lean();

        if (!fullTimetable) return;

        const slotTeacherIds = await TimetableSlot.find({
          timetable_id: fullTimetable._id,
        }).distinct("teacher_id");

        const teacherUserIds = await Teacher.find({
          _id: { $in: slotTeacherIds },
        }).distinct("user_id");

        const studentQuery = {
          course_id: fullTimetable.course_id,
          currentSemester: fullTimetable.semester,
          status: "APPROVED",
          college_id: req.college_id,
        };
        if (fullTimetable.division) {
          studentQuery.division = fullTimetable.division;
        }

        const studentUserIds = await Student.find(studentQuery).distinct("user_id");

        const uniqueTeacherUserIds = [
          ...new Set(teacherUserIds.map(String)),
        ];
        const uniqueStudentUserIds = [
          ...new Set(studentUserIds.map(String)),
        ];

        const allNotifications = [];

        uniqueTeacherUserIds.forEach((uid) => {
          allNotifications.push({
            college_id: req.college_id,
            createdBy: req.user.id,
            createdByRole: "HOD",
            target: "INDIVIDUAL",
            target_users: [uid],
            title: `Schedule Change: ${approvedException.type}`,
            message: `A timetable exception (${approvedException.type}) on ${new Date(approvedException.exceptionDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} affects your schedule. Reason: ${approvedException.reason}`,
            type: "ACADEMIC",
            actionUrl: "/timetable/my-timetable",
            isActive: true,
            isRead: false,
          });
        });

        uniqueStudentUserIds.forEach((uid) => {
          allNotifications.push({
            college_id: req.college_id,
            createdBy: req.user.id,
            createdByRole: "HOD",
            target: "INDIVIDUAL",
            target_users: [uid],
            title: `Schedule Change: ${approvedException.type}`,
            message: `A timetable exception (${approvedException.type}) on ${new Date(approvedException.exceptionDate).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} affects your schedule. Reason: ${approvedException.reason}`,
            type: "ACADEMIC",
            actionUrl: "/student/timetable",
            isActive: true,
            isRead: false,
          });
        });

        if (allNotifications.length === 0) return;

        await Notification.insertMany(allNotifications);

        approvedException.notificationsSent = true;
        await approvedException.save();
      } catch (notifErr) {
        console.error("Failed to send affected-user notifications:", notifErr.message);
      }
    })();

    // 📋 AUDIT LOG: Log exception approval
    (async () => {
      try {
        await AuditLog.create({
          collegeId: req.college_id,
          userId: req.user.id,
          userEmail: req.user.email,
          userRole: req.user.role,
          action: "TIMETABLE_EXCEPTION_APPROVED",
          resourceType: "TimetableException",
          resourceId: approvedException._id,
          ipAddress: req.ip || req.connection?.remoteAddress || "unknown",
          userAgent: req.get("user-agent"),
          endpoint: req.originalUrl,
          method: req.method,
          statusCode: 200,
          oldValues: { status: "PENDING" },
          newValues: { status: "APPROVED" },
        });
      } catch (auditErr) {
        console.error("Audit log failed for exception approval:", auditErr.message);
      }
    })();

    ApiResponse.success(res, { exception: approvedException }, "Exception approved successfully");
  } catch (error) {
    next(error);
  }
};

/* =========================================================
   REJECT EXCEPTION
   PUT /api/timetable/exceptions/:exceptionId/reject
   ========================================================= */
exports.rejectException = async (req, res, next) => {
  try {
    const { exceptionId } = req.params;
    const { rejectionReason } = req.body;

    if (!rejectionReason) {
      throw new AppError("rejectionReason is required", 400, "MISSING_REASON");
    }

    // 1️⃣ Find exception (to get timetable_id)
    const exception = await TimetableException.findOne({
      _id: exceptionId,
      college_id: req.college_id,
      isActive: true,
    });

    if (!exception) {
      throw new AppError("Exception not found", 404, "EXCEPTION_NOT_FOUND");
    }

    // 2️⃣ Verify HOD and timetable
    const timetable = await Timetable.findOne({
      _id: exception.timetable_id,
      college_id: req.college_id,
    });
    if (!timetable) {
      throw new AppError("Timetable not found", 404, "TIMETABLE_NOT_FOUND");
    }

    assertTimetableMutable(timetable, "exception");

    const teacher = await teacherService.getTeacherWithValidation(
      req.user.id,
      req.college_id,
      true,
    );

    const { isHOD = false } =
      (await teacherService.getHODStatus(teacher, req.college_id)) || {};

    if (!isHOD || teacher.department_id.toString() !== timetable.department_id.toString()) {
      throw new AppError(
        "Access denied: Only HOD can reject exceptions",
        403,
        "HOD_ONLY",
      );
    }

    // 🔒 SECURITY: Prevent HOD from rejecting own request
    if (exception.createdBy && exception.createdBy.toString() === req.user.id.toString()) {
      throw new AppError(
        "Cannot reject your own exception request. Please ask another HOD to process.",
        403,
        "SELF_REJECTION_NOT_ALLOWED",
      );
    }

    // 3️⃣ Perform atomic state transition REJECTED
    const rejectedException = await TimetableException.findOneAndUpdate(
      { _id: exceptionId, college_id: req.college_id, status: "PENDING" },
      {
        $set: {
          status: "REJECTED",
          rejectedBy: req.user.id,
          rejectedAt: new Date(),
          rejectionReason,
        },
      },
      { new: true },
    );

    if (!rejectedException) {
      throw new AppError(
        "Exception has already been processed",
        409,
        "EXCEPTION_ALREADY_PROCESSED",
      );
    }

    // 🗑️ Invalidate cache for this timetable
    scheduleCache.invalidateTimetable(timetable._id);

    // 🔔 NOTIFICATION: Notify request creator
    (async () => {
      try {
        if (rejectedException.createdBy) {
          await Notification.create({
            college_id: req.college_id,
            createdBy: req.user.id,
            createdByRole: "HOD",
            target: "INDIVIDUAL",
            target_users: [rejectedException.createdBy],
            targetRoles: ["TEACHER", "HOD"],
            title: "Timetable Exception Rejected",
            message: `Your timetable exception request has been rejected. Reason: ${rejectionReason}`,
            type: "ACADEMIC",
            actionUrl: "/timetable/exceptions",
          });
        }
      } catch (notifErr) {
        console.error("Failed to send rejection notification:", notifErr.message);
      }
    })();

    // 📋 AUDIT LOG: Log exception rejection
    (async () => {
      try {
        await AuditLog.create({
          collegeId: req.college_id,
          userId: req.user.id,
          userEmail: req.user.email,
          userRole: req.user.role,
          action: "TIMETABLE_EXCEPTION_REJECTED",
          resourceType: "TimetableException",
          resourceId: rejectedException._id,
          ipAddress: req.ip || req.connection?.remoteAddress || "unknown",
          userAgent: req.get("user-agent"),
          endpoint: req.originalUrl,
          method: req.method,
          statusCode: 200,
          oldValues: { status: "PENDING" },
          newValues: { status: "REJECTED", rejectionReason: rejectionReason },
        });
      } catch (auditErr) {
        console.error("Audit log failed for exception rejection:", auditErr.message);
      }
    })();

    ApiResponse.success(res, { exception: rejectedException }, "Exception rejected successfully");
  } catch (error) {
    next(error);
  }
};

/* =========================================================
    GET PENDING APPROVALS
    GET /api/timetable/exceptions/pending
  ========================================================= */
exports.getPendingApprovals = async (req, res, next) => {
  try {
    const teacher = await teacherService.getTeacherWithValidation(
      req.user.id,
      req.college_id,
      true,
    );

    const { isHOD = false } =
      (await teacherService.getHODStatus(teacher, req.college_id)) || {};
    if (!isHOD) {
      throw new AppError(
        "Access denied: Only HOD can view pending approvals",
        403,
        "HOD_ONLY",
      );
    }

    // Get timetables for HOD's department
    const departmentTimetables = await Timetable.find({
      college_id: req.college_id,
      department_id: teacher.department_id,
    }).select("_id");

    const timetableIds = departmentTimetables.map(t => t._id);

    const {
      page = 1,
      limit = 20,
      status,
      type,
      search,
      searchTeacher,
      searchSubject,
    } = req.query;

    // Build query
    const query = {
      college_id: req.college_id,
      timetable_id: { $in: timetableIds },
      status: "PENDING",
      isActive: true,
    };

    // Filter by status (for flexibility if needed)
    if (status) {
      query.status = status;
    }

    // Filter by type
    if (type) {
      query.type = type;
    }

    // Search by teacher name/email or subject name/code
    if (search || searchTeacher || searchSubject) {
      const searchFilter = await buildApprovalSearchFilter({
        collegeId: req.college_id,
        timetableIds,
        search,
        searchTeacher,
        searchSubject,
      });
      if (searchFilter) {
        Object.assign(query, searchFilter);
      }
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const pendingExceptions = await TimetableException.find(query)
      .populate("timetable_id", "name semester academicYear course_id")
      .populate({
        path: "slot_id",
        select: "day startTime endTime teacher_id",
        populate: {
          path: "subject_id",
          select: "name code"
        }
      })
      .populate("extraSlot.subject_id", "name code")
      .populate("extraSlot.teacher_id", "name")
      .populate("createdBy", "name email")
      .populate("substituteTeacher", "name")
      .populate("rescheduledSlotId", "day startTime endTime")
      .sort({ exceptionDate: 1, createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await TimetableException.countDocuments(query);

    ApiResponse.success(
      res,
      {
        exceptions: pendingExceptions,
        pendingExceptions,
        count: pendingExceptions.length,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total,
          totalPages: Math.ceil(total / parseInt(limit)),
        },
      },
      "Pending approvals fetched successfully",
    );
  } catch (error) {
    next(error);
  }
};

/* =========================================================
    GET MY EXCEPTIONS (Teacher's own requests)
    GET /api/timetable/exceptions/my
========================================================= */
exports.getMyExceptions = async (req, res, next) => {
  try {
    const { status, page = 1, limit = 50 } = req.query;

    // Build query - teacher can only see their own requests
    const query = {
      college_id: req.college_id,
      createdBy: req.user.id,
      isActive: true,
    };

    // Filter by status if provided
    if (status) {
      query.status = status;
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const exceptions = await TimetableException.find(query)
      .populate("timetable_id", "name semester academicYear course_id")
      .populate({
        path: "slot_id",
        select: "day startTime endTime teacher_id",
        populate: {
          path: "subject_id",
          select: "name code"
        }
      })
      .populate("approvedBy", "name email")
      .populate("rejectedBy", "name email")
      .populate("withdrawnBy", "name email")
      .populate("substituteTeacher", "name")
      .populate("rescheduledSlotId", "day startTime endTime")
      .populate({
        path: "reassignedExceptionId",
        select: "type status substituteTeacher reason",
        populate: {
          path: "substituteTeacher",
          select: "name",
        },
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await TimetableException.countDocuments(query);

    ApiResponse.success(
      res,
      {
        exceptions,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total,
          totalPages: Math.ceil(total / parseInt(limit)),
        },
      },
      "My exceptions fetched successfully",
    );
  } catch (error) {
    next(error);
  }
};

/* =========================================================
     GET APPROVAL HISTORY (HOD's department - APPROVED/REJECTED)
     GET /api/timetable/exceptions/history
  ========================================================= */
exports.getApprovalHistory = async (req, res, next) => {
  try {
    const teacher = await teacherService.getTeacherWithValidation(
      req.user.id,
      req.college_id,
      true,
    );

    const { isHOD = false } =
      (await teacherService.getHODStatus(teacher, req.college_id)) || {};
    if (!isHOD) {
      throw new AppError(
        "Access denied: Only HOD can view approval history",
        403,
        "HOD_ONLY",
      );
    }

    // Get timetables for HOD's department
    const departmentTimetables = await Timetable.find({
      college_id: req.college_id,
      department_id: teacher.department_id,
    }).select("_id");

    const timetableIds = departmentTimetables.map(t => t._id);

    const {
      page = 1,
      limit = 20,
      status,
      type,
      search,
      searchTeacher,
      searchSubject,
    } = req.query;

    // Build base query
    const baseQuery = {
      college_id: req.college_id,
      timetable_id: { $in: timetableIds },
      status: { $in: ["APPROVED", "COMPLETED", "REJECTED", "WITHDRAWN"] },
      isActive: true,
    };

    // Filter by specific status
    if (status) {
      baseQuery.status = status;
    }

    // Filter by type
    if (type) {
      baseQuery.type = type;
    }

    // Search by teacher name/email or subject name/code
    if (search || searchTeacher || searchSubject) {
      const searchFilter = await buildApprovalSearchFilter({
        collegeId: req.college_id,
        timetableIds,
        search,
        searchTeacher,
        searchSubject,
      });
      if (searchFilter) {
        Object.assign(baseQuery, searchFilter);
      }
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const historyExceptions = await TimetableException.find(baseQuery)
      .populate("timetable_id", "name semester academicYear course_id")
      .populate({
        path: "slot_id",
        select: "day startTime endTime teacher_id",
        populate: {
          path: "subject_id",
          select: "name code"
        }
      })
      .populate("extraSlot.subject_id", "name code")
      .populate("extraSlot.teacher_id", "name")
      .populate("createdBy", "name email")
      .populate("approvedBy", "name email")
      .populate("rejectedBy", "name email")
      .populate("withdrawnBy", "name email")
      .populate("substituteTeacher", "name")
      .populate("rescheduledSlotId", "day startTime endTime")
      .populate({
        path: "reassignedExceptionId",
        select: "type status substituteTeacher reason",
        populate: {
          path: "substituteTeacher",
          select: "name",
        },
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await TimetableException.countDocuments(baseQuery);

    const approved = historyExceptions.filter(
      (exception) =>
        exception.status === "APPROVED" || exception.status === "COMPLETED",
    );
    const rejected = historyExceptions.filter((exception) => exception.status === "REJECTED");
    const withdrawn = historyExceptions.filter((exception) => exception.status === "WITHDRAWN");

    ApiResponse.success(
      res,
      {
        exceptions: historyExceptions,
        approved,
        rejected,
        withdrawn,
        count: historyExceptions.length,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total,
          totalPages: Math.ceil(total / parseInt(limit)),
        },
      },
      "Approval history fetched successfully",
    );
  } catch (error) {
    next(error);
  }
};

/* =========================================================
   GET TEACHER'S SCHEDULED SLOTS FOR EXCEPTION SELECTION
   GET /api/timetable/my-slots?startDate=...&endDate=...&timetableId=...&teacherId=...
========================================================= */
exports.getMyScheduledSlotsForException = async (req, res, next) => {
  try {
    const { startDate, endDate, timetableId, teacherId } = req.query;
    const rawStart = startDate || req.query.date;
    const rawEnd = endDate || rawStart;

    if (!rawStart) {
      throw new AppError(
        "startDate query parameter is required",
        400,
        "MISSING_DATE",
      );
    }

    const start = parseLocalDateSafe(rawStart);
    const end = parseLocalDateSafe(rawEnd);
    start.setHours(0, 0, 0, 0);
    end.setHours(0, 0, 0, 0);

    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      throw new AppError("Invalid date format", 400, "INVALID_DATE");
    }

    if (end < start) {
      throw new AppError(
        "endDate cannot be before startDate",
        400,
        "INVALID_DATE_RANGE",
      );
    }

    const dayDiff = Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1;
    if (dayDiff > 31) {
      throw new AppError(
        "Date range cannot exceed 31 days",
        400,
        "DATE_RANGE_TOO_LARGE",
      );
    }

    const teacher = await teacherService.getTeacherWithValidation(
      req.user.id,
      req.college_id,
      true,
    );

    const { isHOD = false } =
      (await teacherService.getHODStatus(teacher, req.college_id)) || {};
    const isHodActor = Boolean(isHOD || req.user.role === "HOD");

    const ttQuery = {
      college_id: req.college_id,
      department_id: teacher.department_id,
      status: "PUBLISHED",
    };
    if (timetableId) {
      ttQuery._id = timetableId;
    }

    const timetables = await Timetable.find(ttQuery).select(
      "_id name semester academicYear division workingDays startDate endDate",
    );

    if (timetables.length === 0) {
      return ApiResponse.success(
        res,
        { slots: [], count: 0 },
        "No published timetables found",
      );
    }

    const timetableMap = new Map(
      timetables.map((tt) => [tt._id.toString(), tt]),
    );
    const timetableIds = timetables.map((tt) => tt._id);

    const slotQuery = {
      college_id: req.college_id,
      timetable_id: { $in: timetableIds },
    };

    if (!isHodActor) {
      slotQuery.teacher_id = teacher._id;
    } else if (teacherId && teacherId !== "ALL") {
      const targetTeacher = await Teacher.findOne({
        _id: teacherId,
        college_id: req.college_id,
        department_id: teacher.department_id,
      }).select("_id");

      if (!targetTeacher) {
        throw new AppError(
          "Teacher not found in your department",
          404,
          "TEACHER_NOT_FOUND",
        );
      }
      slotQuery.teacher_id = targetTeacher._id;
    }

    const teacherSlots = await TimetableSlot.find(slotQuery)
      .populate("subject_id", "name code")
      .populate("teacher_id", "name employeeId")
      .sort({ startTime: 1 });

    const rangeEndInclusive = new Date(end);
    rangeEndInclusive.setHours(23, 59, 59, 999);

    const existingExceptions = await TimetableException.find({
      college_id: req.college_id,
      timetable_id: { $in: timetableIds },
      exceptionDate: { $gte: start, $lte: rangeEndInclusive },
      status: { $in: ["PENDING", "APPROVED"] },
      isActive: true,
    }).select("_id timetable_id slot_id exceptionDate type status");

    const resultSlots = [];
    const cursor = new Date(start);
    while (cursor <= end) {
      const dateStr = formatDate(cursor);
      const dayName = getDayName(cursor);

      for (const slot of teacherSlots) {
        if (slot.day !== dayName) continue;
        const tt = timetableMap.get(slot.timetable_id.toString());
        if (!tt) continue;

        if (
          Array.isArray(tt.workingDays) &&
          tt.workingDays.length > 0 &&
          !tt.workingDays.includes(dayName)
        ) {
          continue;
        }

        if (tt.startDate && tt.endDate) {
          const ttStart = parseLocalDateSafe(tt.startDate);
          const ttEnd = parseLocalDateSafe(tt.endDate);
          ttStart.setHours(0, 0, 0, 0);
          ttEnd.setHours(23, 59, 59, 999);
          if (cursor < ttStart || cursor > ttEnd) {
            continue;
          }
        }

        const matchingException = existingExceptions.find((exc) => {
          if (formatDate(exc.exceptionDate) !== dateStr) return false;
          if (exc.timetable_id.toString() !== tt._id.toString()) return false;
          return (
            !exc.slot_id || exc.slot_id.toString() === slot._id.toString()
          );
        });

        resultSlots.push({
          date: dateStr,
          day: dayName,
          timetable_id: tt._id,
          timetableName: tt.name,
          semester: tt.semester,
          division: tt.division || null,
          academicYear: tt.academicYear,
          slot_id: slot._id,
          startTime: slot.startTime,
          endTime: slot.endTime,
          room: slot.room || null,
          slotType: slot.slotType,
          subject: slot.subject_id || null,
          teacher: slot.teacher_id || null,
          existingException: matchingException
            ? {
                _id: matchingException._id,
                type: matchingException.type,
                status: matchingException.status,
              }
            : null,
        });
      }

      cursor.setDate(cursor.getDate() + 1);
    }

    resultSlots.sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return String(a.startTime).localeCompare(String(b.startTime));
    });

    ApiResponse.success(
      res,
      { slots: resultSlots, count: resultSlots.length },
      "Teacher scheduled slots fetched successfully",
    );
  } catch (error) {
    next(error);
  }
};

/* =========================================================
   ASSIGN SUBSTITUTE TEACHER TO CANCELLED EXCEPTION (HOD)
   PUT /api/timetable/exceptions/:exceptionId/assign-substitute
========================================================= */
exports.assignSubstituteToCancelledException = async (req, res, next) => {
  try {
    const { exceptionId } = req.params;
    const { substituteTeacher, reason } = req.body;

    if (!substituteTeacher) {
      throw new AppError(
        "substituteTeacher is required",
        400,
        "SUBSTITUTE_TEACHER_REQUIRED",
      );
    }

    const exception = await TimetableException.findOne({
      _id: exceptionId,
      college_id: req.college_id,
      isActive: true,
    });

    if (!exception) {
      throw new AppError("Exception not found", 404, "EXCEPTION_NOT_FOUND");
    }

    if (exception.type !== "CANCELLED") {
      throw new AppError(
        "Substitute teacher can only be assigned to CANCELLED exceptions",
        400,
        "INVALID_EXCEPTION_TYPE",
      );
    }

    if (!exception.slot_id) {
      throw new AppError(
        "Cannot assign substitute to an exception without a specific slot",
        400,
        "SLOT_REQUIRED",
      );
    }

    if (!["PENDING", "APPROVED"].includes(exception.status)) {
      throw new AppError(
        "Exception has already been processed or reassigned",
        409,
        "EXCEPTION_ALREADY_PROCESSED",
      );
    }

    const timetable = await Timetable.findOne({
      _id: exception.timetable_id,
      college_id: req.college_id,
    });

    if (!timetable) {
      throw new AppError("Timetable not found", 404, "TIMETABLE_NOT_FOUND");
    }

    assertTimetableMutable(timetable, "exception");

    const hodTeacher = await teacherService.getTeacherWithValidation(
      req.user.id,
      req.college_id,
      true,
    );
    const { isHOD } = await teacherService.getHODStatus(
      hodTeacher,
      req.college_id,
    );

    if (
      !isHOD ||
      hodTeacher.department_id.toString() !== timetable.department_id.toString()
    ) {
      throw new AppError(
        "Access denied: Only department HOD can assign substitutes",
        403,
        "HOD_ONLY",
      );
    }

    const slot = await TimetableSlot.findOne({
      _id: exception.slot_id,
      timetable_id: timetable._id,
      college_id: req.college_id,
    });

    if (!slot) {
      throw new AppError("Slot not found in timetable", 404, "SLOT_NOT_FOUND");
    }

    const subTeacherDoc = await assertActiveTeacher(
      substituteTeacher,
      req.college_id,
      timetable.department_id,
      "Substitute teacher",
    );

    if (slot.teacher_id && String(slot.teacher_id) === String(subTeacherDoc._id)) {
      throw new AppError(
        "Substitute teacher must be different from the original class teacher",
        400,
        "SAME_TEACHER",
      );
    }

    await assertSubstituteTeacherCourseMatch(slot, subTeacherDoc, req.college_id, timetable);

    const hasConflict = await exceptionValidationService.checkTeacherConflict(
      subTeacherDoc._id,
      exception.exceptionDate,
      slot.startTime,
      slot.endTime,
      req.college_id,
      timetable.academicYear,
      timetable.semester,
    );

    if (hasConflict) {
      throw new AppError(
        `${subTeacherDoc.name} is already assigned to another class during ${slot.startTime} - ${slot.endTime}`,
        409,
        "TEACHER_CONFLICT",
      );
    }

    const existingTeacherChange = await TimetableException.findOne({
      college_id: req.college_id,
      timetable_id: timetable._id,
      slot_id: slot._id,
      exceptionDate: exception.exceptionDate,
      type: "TEACHER_CHANGE",
      status: { $in: ["PENDING", "APPROVED"] },
      isActive: true,
    });

    if (existingTeacherChange) {
      throw duplicateExceptionError();
    }

    const substituteException = await TimetableException.create({
      college_id: req.college_id,
      timetable_id: timetable._id,
      slot_id: slot._id,
      exceptionDate: exception.exceptionDate,
      type: "TEACHER_CHANGE",
      status: "APPROVED",
      reason:
        reason?.trim() ||
        `Substitute assigned by HOD (${exception.reason})`,
      substituteTeacher: subTeacherDoc._id,
      createdBy: req.user.id,
      approvedBy: req.user.id,
      approvedAt: new Date(),
      notifyAffected: true,
      requestGroupId: exception.requestGroupId || null,
    });

    const updatedCancelledException = await TimetableException.findOneAndUpdate(
      {
        _id: exception._id,
        college_id: req.college_id,
        status: { $in: ["PENDING", "APPROVED"] },
      },
      {
        $set: {
          status: "COMPLETED",
          approvedBy: exception.approvedBy || req.user.id,
          approvedAt: exception.approvedAt || new Date(),
          reassignedExceptionId: substituteException._id,
        },
      },
      { new: true },
    )
      .populate("timetable_id", "name semester academicYear course_id")
      .populate({
        path: "slot_id",
        select: "day startTime endTime",
        populate: { path: "subject_id", select: "name code" },
      })
      .populate({
        path: "reassignedExceptionId",
        select: "type status substituteTeacher reason",
        populate: { path: "substituteTeacher", select: "name" },
      });

    const populatedSubstitute = await TimetableException.findById(
      substituteException._id,
    )
      .populate("substituteTeacher", "name")
      .populate("slot_id", "day startTime endTime");

    scheduleCache.invalidateTimetable(timetable._id);

    // Notify original teacher and substitute teacher
    (async () => {
      try {
        const recipients = new Set();
        if (exception.createdBy) recipients.add(String(exception.createdBy));
        if (subTeacherDoc.user_id) recipients.add(String(subTeacherDoc.user_id));

        if (recipients.size > 0) {
          await Notification.create({
            college_id: req.college_id,
            createdBy: req.user.id,
            createdByRole: "HOD",
            target: "INDIVIDUAL",
            target_users: [...recipients],
            targetRoles: ["TEACHER", "HOD"],
            title: "Substitute Teacher Assigned",
            message: `${subTeacherDoc.name} has been assigned for ${slot.startTime} - ${slot.endTime} on ${formatDate(exception.exceptionDate)}.`,
            type: "ACADEMIC",
            actionUrl: "/timetable/exceptions",
          });
        }
      } catch (notifErr) {
        console.error("Failed to send substitute notification:", notifErr.message);
      }
    })();

    ApiResponse.success(
      res,
      {
        exception: updatedCancelledException,
        substituteException: populatedSubstitute,
      },
      `Substitute teacher ${subTeacherDoc.name} assigned successfully`,
    );
  } catch (error) {
    next(error);
  }
};

/* =========================================================
   DECLARE HOLIDAY ACROSS TIMETABLE(S) / DEPARTMENT / COLLEGE
   POST /api/timetable/exceptions/holiday
========================================================= */
exports.createHolidayException = async (req, res, next) => {
  try {
    const actor = await resolveExceptionActor(req, null);
    if (!actor.isAuthority) {
      throw new AppError(
        "Only HOD, Principal, or College Admin can declare holidays",
        403,
        "AUTHORITY_REQUIRED_FOR_EXCEPTION_TYPE",
      );
    }

    const {
      exceptionDate,
      endDate,
      reason,
      timetableId,
      timetableIds,
      slot_id = null,
    } = req.body;

    if (!exceptionDate || !reason || !String(reason).trim()) {
      throw new AppError(
        "Missing required fields: exceptionDate and reason",
        400,
        "MISSING_FIELDS",
      );
    }

    const start = parseLocalDateSafe(exceptionDate);
    const end = endDate ? parseLocalDateSafe(endDate) : new Date(start);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      throw new AppError("Invalid holiday date", 400, "INVALID_DATE");
    }
    if (end < start) {
      throw new AppError(
        "endDate cannot be before exceptionDate",
        400,
        "INVALID_DATE_RANGE",
      );
    }
    const daySpan = Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1;
    if (daySpan > 31) {
      throw new AppError(
        "Holiday range cannot exceed 31 days",
        400,
        "DATE_RANGE_TOO_LARGE",
      );
    }

    const requestedIds = Array.isArray(timetableIds) && timetableIds.length > 0
      ? timetableIds
      : timetableId
        ? [timetableId]
        : null;

    if (slot_id && (!requestedIds || requestedIds.length !== 1)) {
      throw new AppError(
        "Single-slot holidays require a single target timetable",
        400,
        "INVALID_HOLIDAY_SCOPE",
      );
    }

    const ttQuery = {
      college_id: req.college_id,
      status: requestedIds ? { $ne: "ARCHIVED" } : "PUBLISHED",
    };

    if (requestedIds) {
      ttQuery._id = { $in: requestedIds };
    }
    if (!["COLLEGE_ADMIN", "PRINCIPAL"].includes(req.user.role) && actor.teacher) {
      ttQuery.department_id = actor.teacher.department_id;
    }

    const targetTimetables = await Timetable.find(ttQuery).select(
      "_id name department_id status",
    );

    if (targetTimetables.length === 0) {
      throw new AppError(
        "No active timetables found for the requested holiday scope",
        404,
        "TIMETABLE_NOT_FOUND",
      );
    }

    if (slot_id) {
      await assertTeacherOwnsSlot(
        slot_id,
        targetTimetables[0]._id,
        actor.teacher?._id,
        req.college_id,
        true,
      );
    }

    const createdIds = [];
    const skipped = [];
    const now = new Date();
    const trimmedReason = String(reason).trim();
    const affectedTimetableIds = new Set();

    const cursor = new Date(start);
    while (cursor <= end) {
      const dateForDay = new Date(cursor);
      const dateStr = formatDate(dateForDay);

      for (const tt of targetTimetables) {
        const existing = await TimetableException.findOne({
          college_id: req.college_id,
          timetable_id: tt._id,
          slot_id: slot_id || null,
          exceptionDate: dateForDay,
          type: "HOLIDAY",
          status: { $in: ["PENDING", "APPROVED"] },
          isActive: true,
        });

        if (existing) {
          skipped.push({
            timetableId: tt._id,
            timetableName: tt.name,
            date: dateStr,
            reason: "Holiday already exists",
          });
          continue;
        }

        try {
          const created = await TimetableException.create({
            college_id: req.college_id,
            timetable_id: tt._id,
            slot_id: slot_id || null,
            exceptionDate: dateForDay,
            type: "HOLIDAY",
            status: "APPROVED",
            approvedBy: req.user.id,
            approvedAt: now,
            reason: trimmedReason,
            createdBy: req.user.id,
            notifyAffected: true,
          });
          createdIds.push(created._id);
          affectedTimetableIds.add(tt._id.toString());
        } catch (err) {
          if (isTimetableExceptionDuplicateError(err)) {
            skipped.push({
              timetableId: tt._id,
              timetableName: tt.name,
              date: dateStr,
              reason: "Holiday already exists",
            });
            continue;
          }
          throw err;
        }
      }

      cursor.setDate(cursor.getDate() + 1);
    }

    affectedTimetableIds.forEach((ttId) => scheduleCache.invalidateTimetable(ttId));

    ApiResponse.created(
      res,
      {
        createdCount: createdIds.length,
        skippedCount: skipped.length,
        timetableCount: targetTimetables.length,
        exceptionIds: createdIds,
        skipped,
      },
      `Holiday applied (${createdIds.length} created, ${skipped.length} skipped)`,
    );
  } catch (error) {
    next(error);
  }
};
