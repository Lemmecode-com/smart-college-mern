const mongoose = require("mongoose");
const PDFDocument = require("pdfkit");
const fs = require("fs");
const path = require("path");

const AttendanceSession = require("../models/attendanceSession.model");
const AttendanceRecord = require("../models/attendanceRecord.model");
const TimetableSlot = require("../models/timetableSlot.model");
const TimetableException = require("../models/timetableException.model");
const Student = require("../models/student.model");
const Teacher = require("../models/teacher.model");
const Course = require("../models/course.model");
const Subject = require("../models/subject.model");
const Department = require("../models/department.model");
const College = require("../models/college.model");
const AppError = require("../utils/AppError");
const ApiResponse = require("../utils/ApiResponse");
const {
  getDayName,
  isDateMatchesDay,
  isPastDate,
  isFutureDate,
  isToday,
  getISTDayBounds,
} = require("../utils/date.utils");
const {
  filterSlotsForDateAcrossTimetables,
} = require("../utils/timetableWeek.util");

/**
 * Find an active, approved HOLIDAY exception blocking a slot on the given IST date.
 * - Full-day holiday: type "HOLIDAY", slot_id: null, status: "APPROVED", isActive: true
 * - Single-slot holiday: type "HOLIDAY", slot_id: slotId, status: "APPROVED", isActive: true
 */
async function findBlockingHolidayException({
  collegeId,
  timetableId = null,
  slotId = null,
  date,
}) {
  const bounds = getISTDayBounds(date);
  if (!bounds) return null;

  let resolvedTimetableId = timetableId;
  if (!resolvedTimetableId && slotId) {
    // Query outside the transaction session to avoid MongoDB IX lock contention during index creation
    const slotDoc = await TimetableSlot.findOne({
      _id: slotId,
      college_id: collegeId,
    })
      .select("timetable_id")
      .lean();
    resolvedTimetableId = slotDoc?.timetable_id || null;
  }

  const slotOrFullDay = slotId
    ? [{ slot_id: null }, { slot_id: slotId }]
    : [{ slot_id: null }];

  const query = {
    college_id: collegeId,
    type: "HOLIDAY",
    status: "APPROVED",
    isActive: true,
    exceptionDate: { $gte: bounds.start, $lt: bounds.end },
    $or: resolvedTimetableId
      ? slotOrFullDay
      : slotId
        ? [{ slot_id: slotId }]
        : [{ slot_id: null }],
  };

  if (resolvedTimetableId) {
    query.timetable_id = resolvedTimetableId;
  }

  const holiday = await TimetableException.findOne(query)
    .select("type reason slot_id timetable_id exceptionDate")
    .sort({ slot_id: 1 })
    .lean();

  return holiday ? { holiday, bounds } : null;
}

function buildHolidayBlockMessage(holiday, istDateStr) {
  const scopeLabel = holiday?.slot_id
    ? "this slot is marked as a holiday"
    : "it is marked as a full-day holiday";
  const reasonSuffix = holiday?.reason ? `: ${holiday.reason}` : "";
  return `Attendance is blocked on ${istDateStr} because ${scopeLabel}${reasonSuffix}`;
}

async function resolveSlotAttendanceExceptions({
  collegeId,
  timetableId = null,
  slotId = null,
  date,
}) {
  const bounds = getISTDayBounds(date);
  if (!bounds) return null;

  let resolvedTimetableId = timetableId;
  let slotDoc = null;
  if (slotId) {
    slotDoc = await TimetableSlot.findOne({
      _id: slotId,
      college_id: collegeId,
    })
      .select("timetable_id teacher_id")
      .lean();
    if (!resolvedTimetableId) {
      resolvedTimetableId = slotDoc?.timetable_id || null;
    }
  }

  const slotOrFullDay = slotId
    ? [{ slot_id: null }, { slot_id: slotId }]
    : [{ slot_id: null }];

  const query = {
    college_id: collegeId,
    type: { $in: ["CANCELLED", "TEACHER_CHANGE"] },
    status: { $in: ["APPROVED", "COMPLETED"] },
    isActive: true,
    exceptionDate: { $gte: bounds.start, $lt: bounds.end },
    $or: resolvedTimetableId
      ? slotOrFullDay
      : slotId
        ? [{ slot_id: slotId }]
        : [{ slot_id: null }],
  };

  if (resolvedTimetableId) {
    query.timetable_id = resolvedTimetableId;
  }

  const exceptions = await TimetableException.find(query)
    .select(
      "type status reason slot_id timetable_id exceptionDate substituteTeacher reassignedExceptionId",
    )
    .populate("substituteTeacher", "name")
    .lean();

  const teacherChange = slotId
    ? exceptions.find(
        (exc) =>
          exc.type === "TEACHER_CHANGE" &&
          exc.status === "APPROVED" &&
          exc.slot_id &&
          exc.slot_id.toString() === slotId.toString(),
      ) || null
    : null;

  const cancelled = !teacherChange
    ? exceptions.find(
        (exc) =>
          exc.type === "CANCELLED" &&
          (exc.status === "APPROVED" ||
            (exc.status === "COMPLETED" && exc.reassignedExceptionId)) &&
          (!exc.slot_id ||
            (slotId && exc.slot_id.toString() === slotId.toString())),
      ) || null
    : null;

  return { bounds, slotDoc, teacherChange, cancelled };
}

function buildCancelledBlockMessage(cancelled, istDateStr) {
  const scopeLabel = cancelled?.slot_id
    ? "this class is cancelled"
    : "classes are cancelled";
  const reasonSuffix = cancelled?.reason ? `: ${cancelled.reason}` : "";
  return `Attendance is blocked on ${istDateStr} because ${scopeLabel}${reasonSuffix}`;
}

function buildReplacedTeacherBlockMessage(teacherChange, istDateStr) {
  const subName = teacherChange?.substituteTeacher?.name;
  const subSuffix = subName ? ` (${subName})` : "";
  return `Attendance is blocked on ${istDateStr} because a substitute teacher${subSuffix} is assigned to this class`;
}

/* =========================================================
   CREATE ATTENDANCE SESSION (Teacher)
   MUST: Only for TODAY, and date must match slot's day
   
   FIX: Edge Case 2 - Concurrent Session Creation
   - Use MongoDB session for atomic operations
   - Check duplicate within transaction
========================================================= */
exports.createAttendanceSession = async (req, res, next) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const { slot_id, lectureDate, lectureNumber } = req.body;

    console.log("🟢 [CREATE SESSION] Request received:", {
      slot_id,
      lectureDate,
      lectureNumber,
      collegeId: req.college_id,
      userId: req.user.id,
    });

    if (!lectureNumber) {
      throw new AppError("lectureNumber is required", 400, "MISSING_FIELD");
    }

    const collegeId = req.college_id;
    const userId = req.user.id;
    const userEmail = req.user.email;

    // Resolve teacher
    let teacher = await Teacher.findOne({
      user_id: userId,
      college_id: collegeId,
    }).session(session);
    if (!teacher && userEmail) {
      teacher = await Teacher.findOne({
        email: userEmail,
        college_id: collegeId,
      }).session(session);
    }

    console.log(
      "🔵 [CREATE SESSION] Teacher found:",
      teacher?._id,
      teacher?.name,
    );

    if (!teacher) {
      throw new AppError(
        "Teacher profile not linked with user",
        403,
        "TEACHER_NOT_FOUND",
      );
    }

    // ✅ Validate slot AND teacher ownership
    const slot = await TimetableSlot.findOne({
      _id: slot_id,
      college_id: collegeId,
    })
      .populate("subject_id", "teacher_id name code")
      .session(session);

    console.log(
      "🔵 [CREATE SESSION] Slot found:",
      slot?._id,
      "Subject:",
      slot?.subject_id?.name,
    );

    if (!slot) {
      throw new AppError(
        "Invalid timetable slot for this teacher",
        404,
        "SLOT_NOT_FOUND",
      );
    }

    if (!slot.department_id || !slot.course_id) {
      throw new AppError(
        "Slot data incomplete. Please recreate slot.",
        500,
        "INVALID_SLOT_DATA",
      );
    }

    // ✅ DATE VALIDATION 1: Check if date is provided
    if (!lectureDate) {
      throw new AppError("Lecture date is required", 400, "MISSING_DATE");
    }

    // ✅ DATE VALIDATION 2: Check if date matches slot's day
    const slotDay = slot.day; // e.g., "MON"
    const lectureDay = getDayName(lectureDate); // e.g., "MON"

    if (!isDateMatchesDay(lectureDate, slotDay)) {
      throw new AppError(
        `Invalid date: Slot is for ${slotDay} but provided date is ${lectureDay} (${lectureDate})`,
        400,
        "DATE_DAY_MISMATCH",
      );
    }

    // ✅ DATE VALIDATION 3: Cannot create session for past dates
    if (isPastDate(lectureDate)) {
      throw new AppError(
        "Cannot create attendance session for past dates",
        400,
        "PAST_DATE_NOT_ALLOWED",
      );
    }

    // ✅ DATE VALIDATION 4: Cannot create session for future dates (more than 7 days)
    if (isFutureDate(lectureDate, 7)) {
      throw new AppError(
        "Cannot create attendance session for future dates (max 7 days ahead)",
        400,
        "FUTURE_DATE_NOT_ALLOWED",
      );
    }

    // ✅ DATE VALIDATION 5: ENFORCED - Only allow today's sessions
    if (!isToday(lectureDate)) {
      throw new AppError(
        "Attendance sessions can only be created for today",
        400,
        "ONLY_TODAY_ALLOWED",
      );
    }

    // ✅ HOLIDAY VALIDATION: Block approved & active HOLIDAY exceptions on this IST date
    const holidayMatch = await findBlockingHolidayException({
      collegeId,
      timetableId: slot.timetable_id,
      slotId: slot._id,
      date: lectureDate,
    });
    if (holidayMatch) {
      throw new AppError(
        buildHolidayBlockMessage(
          holidayMatch.holiday,
          holidayMatch.bounds.istDateStr,
        ),
        400,
        "ATTENDANCE_BLOCKED_HOLIDAY",
      );
    }

    // ✅ EXCEPTION VALIDATION (CANCELLED & TEACHER_CHANGE on IST date)
    const exceptionInfo = await resolveSlotAttendanceExceptions({
      collegeId,
      timetableId: slot.timetable_id,
      slotId: slot._id,
      date: lectureDate,
    });
    if (exceptionInfo?.cancelled) {
      throw new AppError(
        buildCancelledBlockMessage(
          exceptionInfo.cancelled,
          exceptionInfo.bounds.istDateStr,
        ),
        400,
        "ATTENDANCE_BLOCKED_CANCELLED",
      );
    }

    const approvedSubstitute = exceptionInfo?.teacherChange || null;
    if (approvedSubstitute) {
      const substituteId = (
        approvedSubstitute.substituteTeacher?._id ||
        approvedSubstitute.substituteTeacher
      )?.toString();
      if (substituteId !== teacher._id.toString()) {
        const isOriginalTeacher =
          slot.subject_id?.teacher_id?.toString() === teacher._id.toString() ||
          slot.teacher_id?.toString() === teacher._id.toString();
        if (isOriginalTeacher) {
          throw new AppError(
            buildReplacedTeacherBlockMessage(
              approvedSubstitute,
              exceptionInfo.bounds.istDateStr,
            ),
            403,
            "ATTENDANCE_BLOCKED_REPLACED_TEACHER",
          );
        }
        throw new AppError(
          `Access denied: You are not the assigned substitute teacher for "${slot.subject_id.name}" on ${exceptionInfo.bounds.istDateStr}.`,
          403,
          "NOT_SUBJECT_TEACHER",
        );
      }
    } else if (slot.subject_id.teacher_id.toString() !== teacher._id.toString()) {
      console.log("🔴 [CREATE SESSION] Teacher mismatch:", {
        slotTeacherId: slot.subject_id.teacher_id.toString(),
        currentTeacherId: teacher._id.toString(),
      });
      throw new AppError(
        `Access denied: You are not the assigned teacher for "${slot.subject_id.name}". Only the subject's assigned teacher can start attendance sessions.`,
        403,
        "NOT_SUBJECT_TEACHER",
      );
    }

    console.log(
      `✅ [CREATE SESSION] Teacher validation passed: ${teacher.name} for ${slot.subject_id.name}`,
    );

    // Prevent duplicate (within transaction for atomicity)
    const existing = await AttendanceSession.findOne({
      slot_id,
      lectureDate: new Date(lectureDate),
      lectureNumber,
    }).session(session);

    if (existing) {
      throw new AppError(
        "Attendance already created for this lecture",
        409,
        "DUPLICATE_SESSION",
      );
    }

    // ✅ CAPTURE SLOT SNAPSHOT (Preserve history)
    const slotWithDetails = await TimetableSlot.findById(slot_id)
      .populate("subject_id", "name code")
      .populate("teacher_id", "name")
      .session(session);

    const slotSnapshot = {
      subject_id: slotWithDetails.subject_id._id,
      subject_name: slotWithDetails.subject_id.name,
      subject_code: slotWithDetails.subject_id.code,
      teacher_id: approvedSubstitute
        ? teacher._id
        : slotWithDetails.teacher_id._id,
      teacher_name: approvedSubstitute
        ? teacher.name
        : slotWithDetails.teacher_id.name,
      day: slotWithDetails.day,
      startTime: slotWithDetails.startTime,
      endTime: slotWithDetails.endTime,
      room: slotWithDetails.room || "",
      slotType: slotWithDetails.slotType || "LECTURE",
    };

    // Count students (include APPROVED and ENROLLED for visibility)
    const totalStudents = await Student.countDocuments({
      college_id: collegeId,
      course_id: slot.course_id,
      status: { $in: ["APPROVED", "ENROLLED"] },
    }).session(session);

    // ✅ FIX: Edge Case 1 - Prevent session creation if no students enrolled
    if (totalStudents === 0) {
      throw new AppError(
        "Cannot create attendance session: No students enrolled in this course",
        400,
        "NO_STUDENTS_ENROLLED",
      );
    }

    // Create session with snapshot (within transaction)
    const [attendanceSession] = await AttendanceSession.create(
      [
        {
          college_id: collegeId,
          department_id: slot.department_id,
          course_id: slot.course_id,
          subject_id: slot.subject_id,
          teacher_id: teacher._id,
          slot_id: slot._id,
          lectureDate: new Date(lectureDate),
          lectureNumber,
          totalStudents,
          status: "OPEN",
          slotSnapshot: slotSnapshot, // ✅ Preserve slot data
        },
      ],
      { session },
    );

    // Commit transaction
    await session.commitTransaction();

    ApiResponse.created(
      res,
      {
        session: attendanceSession,
      },
      "Attendance session created successfully",
    );
  } catch (error) {
    // Abort transaction on error
    await session.abortTransaction();

    // Handle duplicate key error gracefully (race condition)
    if (error.code === 11000) {
      return next(
        new AppError(
          "Attendance session already exists for this slot and lecture number. Another teacher may have created it simultaneously.",
          409,
          "DUPLICATE_SESSION",
        ),
      );
    }
    next(error);
  } finally {
    // End session
    await session.endSession();
  }
};

/* =========================================================
   GET ALL ATTENDANCE SESSIONS (Logged-in Teacher)
   GET /attendance/sessions
   Returns: Sessions with snapshot data

   Access Control:
   - TEACHER: Only their own sessions
   - HOD: All sessions in their department
========================================================= */
exports.getAttendanceSessions = async (req, res, next) => {
  try {
    // 📄 Pagination parameters
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const skip = (page - 1) * limit;

    // 1️⃣ Resolve teacher from logged-in user
    const teacher = await Teacher.findOne({
      user_id: req.user.id,
      college_id: req.college_id,
    });

    if (!teacher) {
      throw new AppError(
        "Teacher profile not found for this user",
        404,
        "TEACHER_NOT_FOUND",
      );
    }

    // 2️⃣ Check if teacher is HOD of their department
    const isHod = await Department.findOne({
      _id: teacher.department_id,
      hod_id: teacher._id,
    });

    // 3️⃣ Build filter based on role
    const filter = {
      college_id: req.college_id,
    };

    if (isHod) {
      // HOD can see all sessions in their department
      filter.department_id = teacher.department_id;
    } else {
      // Regular teacher sees only their own sessions
      filter.teacher_id = teacher._id;
    }

    if (req.query.date && /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date))) {
      const startOfDay = new Date(`${req.query.date}T00:00:00.000Z`);
      const endOfDay = new Date(`${req.query.date}T23:59:59.999Z`);
      filter.lectureDate = { $gte: startOfDay, $lte: endOfDay };
    }

    // 4️⃣ Get total count
    const total = await AttendanceSession.countDocuments(filter);

    // 5️⃣ Fetch paginated sessions
    const sessions = await AttendanceSession.find(filter)
      .populate("subject_id", "name code")
      .populate("course_id", "name")
      .limit(limit)
      .skip(skip)
      .sort({ lectureDate: -1, lectureNumber: -1 });

    // 5.1️⃣ Enrich with live present counts for OPEN sessions
    const sessionIds = sessions.map((s) => s._id);
    const presentRecords = await AttendanceRecord.find({
      session_id: { $in: sessionIds },
      status: "PRESENT",
    }).select("session_id");

    const presentMap = {};
    presentRecords.forEach((r) => {
      const sid = r.session_id.toString();
      presentMap[sid] = (presentMap[sid] || 0) + 1;
    });

    // 6️⃣ Return sessions with snapshot info
    const sessionsWithSnapshot = sessions.map((session) => {
      const sessionObj = session.toObject();
      const sid = session._id.toString();

      if (presentMap[sid] !== undefined) {
        sessionObj.presentCount = presentMap[sid];
      }

      // Use snapshot data if available (for historical accuracy)
      if (sessionObj.slotSnapshot) {
        return {
          ...sessionObj,
          // Snapshot takes precedence for historical data
          subject: {
            _id: sessionObj.slotSnapshot.subject_id,
            name: sessionObj.slotSnapshot.subject_name,
            code: sessionObj.slotSnapshot.subject_code,
          },
          slotDetails: {
            day: sessionObj.slotSnapshot.day,
            startTime: sessionObj.slotSnapshot.startTime,
            endTime: sessionObj.slotSnapshot.endTime,
            room: sessionObj.slotSnapshot.room,
            slotType: sessionObj.slotSnapshot.slotType,
            teacher: {
              _id: sessionObj.slotSnapshot.teacher_id,
              name: sessionObj.slotSnapshot.teacher_name,
            },
          },
          hasSnapshot: true,
        };
      }

      return sessionObj;
    });

    ApiResponse.paginate(
      res,
      sessionsWithSnapshot,
      {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
        hasMore: page * limit < total,
      },
      "Attendance sessions fetched successfully",
    );
  } catch (error) {
    next(error);
  }
};

/* =========================================================
   GET SINGLE ATTENDANCE SESSION
   GET /attendance/sessions/:sessionId
========================================================= */
exports.getAttendanceSessionById = async (req, res) => {
  try {
    const session = await AttendanceSession.findOne({
      _id: req.params.sessionId,
      college_id: req.college_id,
    })
      .populate("subject_id", "name code")
      .populate("course_id", "name");

    if (!session) {
      return res.status(404).json({
        message: "Attendance session not found",
      });
    }

    res.json(session);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

/* =========================================================
   UPDATE ATTENDANCE SESSION (Only OPEN, Owner Teacher)
   PUT /attendance/sessions/:sessionId
========================================================= */
exports.updateAttendanceSession = async (req, res, next) => {
  try {
    const { lectureDate, lectureNumber } = req.body;
    const collegeId = req.college_id;

    /* ================= Resolve Teacher ================= */
    const teacher = await Teacher.findOne({
      user_id: req.user.id,
      college_id: collegeId,
    });

    if (!teacher) {
      throw new AppError("Teacher profile not found", 403, "TEACHER_NOT_FOUND");
    }

    /* ================= Find Session ================= */
    const session = await AttendanceSession.findOne({
      _id: req.params.sessionId,
      college_id: collegeId,
      teacher_id: teacher._id,
      status: "OPEN",
    });

    if (!session) {
      throw new AppError(
        "Session not found or already closed",
        404,
        "SESSION_NOT_FOUND",
      );
    }

    /* ================= Update ================= */
    if (lectureDate) {
      session.lectureDate = new Date(lectureDate);
    }

    if (lectureNumber) {
      session.lectureNumber = lectureNumber;
    }

    await session.save();

    res.status(200).json({
      message: "Attendance session updated successfully",
      session,
    });
  } catch (error) {
    next(error);
  }
};

/* =========================================================
   GET STUDENTS FOR ATTENDANCE (AUTO – Course Wise)
   GET /attendance/sessions/:sessionId/students
========================================================= */
exports.getStudentsForAttendance = async (req, res) => {
  try {
    const collegeId = req.college_id;

    // Resolve teacher
    const teacher = await Teacher.findOne({
      user_id: req.user.id,
      college_id: collegeId,
    });

    if (!teacher) {
      return res.status(403).json({
        message: "Teacher profile not found",
      });
    }

    // Validate session ownership
    const session = await AttendanceSession.findOne({
      _id: req.params.sessionId,
      college_id: collegeId,
      teacher_id: teacher._id,
      status: "OPEN",
    });

    if (!session) {
      return res.status(404).json({
        message: "Attendance session not found or access denied",
      });
    }

    // Fetch students (include APPROVED and ENROLLED for visibility)
    const students = await Student.find({
      college_id: collegeId,
      course_id: session.course_id,
      status: { $in: ["APPROVED", "ENROLLED"] },
    }).select("_id fullName email");

    res.status(200).json(students);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

/* =========================================================
   MARK ATTENDANCE (Initial)
   POST /attendance/sessions/:sessionId/mark
   
   FIX: Issue #9 - Duplicate Attendance Record Prevention
   - Use MongoDB transaction for atomic operations
   - Handle duplicate key errors gracefully
   - Add audit trail with timestamps
========================================================= */
exports.markAttendance = async (req, res, next) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const { attendance } = req.body;
    const collegeId = req.college_id;

    if (!attendance || !Array.isArray(attendance) || attendance.length === 0) {
      throw new AppError(
        "Attendance data is required",
        400,
        "MISSING_ATTENDANCE",
      );
    }

    const teacher = await Teacher.findOne({
      user_id: req.user.id,
      college_id: collegeId,
    }).session(session);

    if (!teacher) {
      throw new AppError("Teacher profile not found", 403, "TEACHER_NOT_FOUND");
    }

    const attendanceSession = await AttendanceSession.findOne({
      _id: req.params.sessionId,
      college_id: collegeId,
      status: "OPEN",
    }).session(session);

    if (!attendanceSession) {
      throw new AppError(
        "Session not found or closed",
        404,
        "SESSION_NOT_FOUND",
      );
    }

    // ✅ HOLIDAY VALIDATION: Block attendance marking on approved & active holidays
    const holidayMatch = await findBlockingHolidayException({
      collegeId,
      slotId: attendanceSession.slot_id,
      date: attendanceSession.lectureDate,
    });
    if (holidayMatch) {
      throw new AppError(
        buildHolidayBlockMessage(
          holidayMatch.holiday,
          holidayMatch.bounds.istDateStr,
        ),
        400,
        "ATTENDANCE_BLOCKED_HOLIDAY",
      );
    }

    // ✅ EXCEPTION VALIDATION (CANCELLED & TEACHER_CHANGE on IST date)
    const exceptionInfo = await resolveSlotAttendanceExceptions({
      collegeId,
      slotId: attendanceSession.slot_id,
      date: attendanceSession.lectureDate,
    });
    const isSessionOwner =
      attendanceSession.teacher_id.toString() === teacher._id.toString();

    if (exceptionInfo?.cancelled && isSessionOwner) {
      throw new AppError(
        buildCancelledBlockMessage(
          exceptionInfo.cancelled,
          exceptionInfo.bounds.istDateStr,
        ),
        400,
        "ATTENDANCE_BLOCKED_CANCELLED",
      );
    }

    if (exceptionInfo?.teacherChange) {
      const substituteId = (
        exceptionInfo.teacherChange.substituteTeacher?._id ||
        exceptionInfo.teacherChange.substituteTeacher
      )?.toString();
      if (teacher._id.toString() !== substituteId) {
        if (isSessionOwner) {
          throw new AppError(
            buildReplacedTeacherBlockMessage(
              exceptionInfo.teacherChange,
              exceptionInfo.bounds.istDateStr,
            ),
            403,
            "ATTENDANCE_BLOCKED_REPLACED_TEACHER",
          );
        }
        throw new AppError(
          "Session not found or closed",
          404,
          "SESSION_NOT_FOUND",
        );
      }
    } else {
      if (!isSessionOwner) {
        throw new AppError(
          "Session not found or closed",
          404,
          "SESSION_NOT_FOUND",
        );
      }
      if (exceptionInfo?.cancelled) {
        throw new AppError(
          buildCancelledBlockMessage(
            exceptionInfo.cancelled,
            exceptionInfo.bounds.istDateStr,
          ),
          400,
          "ATTENDANCE_BLOCKED_CANCELLED",
        );
      }
      if (
        exceptionInfo?.slotDoc?.teacher_id &&
        exceptionInfo.slotDoc.teacher_id.toString() !== teacher._id.toString()
      ) {
        throw new AppError(
          "Access denied: You are no longer assigned as substitute for this class",
          403,
          "NOT_SUBJECT_TEACHER",
        );
      }
    }

    // ✅ Prevent duplicate attendance save
    const existingRecords = await AttendanceRecord.find({
      session_id: attendanceSession._id,
    }).session(session);

    if (existingRecords.length > 0) {
      throw new AppError(
        "Attendance already saved. Use Edit option",
        409,
        "ATTENDANCE_ALREADY_SAVED",
      );
    }

    const operations = [];
    const timestamp = new Date();

    for (let item of attendance) {
      if (!item.student_id || !item.status) {
        throw new AppError(
          `Invalid attendance data for student: ${item.student_id}`,
          400,
          "INVALID_ATTENDANCE_DATA",
        );
      }

      if (!["PRESENT", "ABSENT"].includes(item.status)) {
        throw new AppError(
          `Invalid status "${item.status}" for student: ${item.student_id}`,
          400,
          "INVALID_STATUS",
        );
      }

      operations.push({
        updateOne: {
          filter: {
            session_id: attendanceSession._id,
            student_id: item.student_id,
          },
          update: {
            college_id: collegeId,
            session_id: attendanceSession._id,
            student_id: item.student_id,
            status: item.status,
            markedBy: teacher._id,
            lastModified: timestamp,
            lastModifiedBy: teacher._id,
          },
          upsert: true,
        },
      });
    }

    // Execute all operations in a single bulkWrite for atomicity
    const result = await AttendanceRecord.bulkWrite(operations, { session });

    // Recompute presentCount and absentCount from persisted records
    const presentCount = await AttendanceRecord.countDocuments({
      session_id: attendanceSession._id,
      college_id: collegeId,
      status: "PRESENT",
    }).session(session);

    const absentCount = await AttendanceRecord.countDocuments({
      session_id: attendanceSession._id,
      college_id: collegeId,
      status: "ABSENT",
    }).session(session);

    const total = presentCount + absentCount;
    attendanceSession.presentCount = presentCount;
    attendanceSession.absentCount = absentCount;
    if (total > attendanceSession.totalStudents) {
      attendanceSession.totalStudents = total;
    }
    await attendanceSession.save({ session });

    // Commit transaction
    await session.commitTransaction();

    res.status(200).json({
      message: "Attendance marked successfully",
      markedCount: result.modifiedCount + result.upsertedCount,
      timestamp,
    });
  } catch (error) {
    // Abort transaction on error
    await session.abortTransaction();

    // Handle duplicate key error gracefully (race condition)
    if (error.code === 11000) {
      return next(
        new AppError(
          "Duplicate attendance record detected. Please refresh and try again.",
          409,
          "DUPLICATE_ATTENDANCE_RECORD",
        ),
      );
    }
    next(error);
  } finally {
    session.endSession();
  }
};

/* =========================================================
   EDIT ATTENDANCE (While OPEN)
   PUT /attendance/sessions/:sessionId/edit
   
   FIX: Issue #9 - Duplicate Attendance Record Prevention
   - Use MongoDB transaction for atomic operations
   - Handle duplicate key errors gracefully
   - Add audit trail with timestamps
========================================================= */
exports.editAttendance = async (req, res, next) => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const { attendance } = req.body;
    const collegeId = req.college_id;

    if (!attendance || !Array.isArray(attendance) || attendance.length === 0) {
      throw new AppError(
        "Attendance data is required",
        400,
        "MISSING_ATTENDANCE",
      );
    }

    // Validate payload entries: non-empty, valid ObjectId, unique student_id, valid status
    const seenStudentIds = new Set();
    for (const item of attendance) {
      if (!item || !item.student_id || !item.status) {
        throw new AppError(
          `Invalid attendance data for student: ${item?.student_id || "unknown"}`,
          400,
          "INVALID_ATTENDANCE_DATA",
        );
      }

      const studentIdStr = item.student_id.toString();
      if (!mongoose.Types.ObjectId.isValid(studentIdStr)) {
        throw new AppError(
          `Invalid student ID: ${item.student_id}`,
          400,
          "INVALID_STUDENT_ID",
        );
      }

      if (seenStudentIds.has(studentIdStr)) {
        throw new AppError(
          `Duplicate student ID in attendance payload: ${item.student_id}`,
          400,
          "DUPLICATE_STUDENT_IN_PAYLOAD",
        );
      }
      seenStudentIds.add(studentIdStr);

      if (!["PRESENT", "ABSENT"].includes(item.status)) {
        throw new AppError(
          `Invalid status "${item.status}" for student: ${item.student_id}`,
          400,
          "INVALID_STATUS",
        );
      }
    }

    // Resolve teacher
    const teacher = await Teacher.findOne({
      user_id: req.user.id,
      college_id: collegeId,
    }).session(session);

    if (!teacher) {
      throw new AppError("Teacher profile not found", 403, "TEACHER_NOT_FOUND");
    }

    // Validate session belongs to college
    const attendanceSession = await AttendanceSession.findOne({
      _id: req.params.sessionId,
      college_id: collegeId,
    }).session(session);

    if (!attendanceSession) {
      throw new AppError(
        "Attendance session not found",
        404,
        "SESSION_NOT_FOUND",
      );
    }

    // Distinguish closed sessions safely without cross-tenant info leakage
    const isSessionOwner =
      attendanceSession.teacher_id.toString() === teacher._id.toString();

    // ✅ EXCEPTION VALIDATION (CANCELLED & TEACHER_CHANGE on IST date)
    const exceptionInfo = await resolveSlotAttendanceExceptions({
      collegeId,
      slotId: attendanceSession.slot_id,
      date: attendanceSession.lectureDate,
    });

    if (exceptionInfo?.teacherChange) {
      const substituteId = (
        exceptionInfo.teacherChange.substituteTeacher?._id ||
        exceptionInfo.teacherChange.substituteTeacher
      )?.toString();
      if (teacher._id.toString() !== substituteId) {
        if (isSessionOwner) {
          throw new AppError(
            buildReplacedTeacherBlockMessage(
              exceptionInfo.teacherChange,
              exceptionInfo.bounds.istDateStr,
            ),
            403,
            "ATTENDANCE_BLOCKED_REPLACED_TEACHER",
          );
        }
        throw new AppError(
          "Attendance session not found",
          404,
          "SESSION_NOT_FOUND",
        );
      }
    } else if (!isSessionOwner) {
      throw new AppError(
        "Attendance session not found",
        404,
        "SESSION_NOT_FOUND",
      );
    }

    if (attendanceSession.status !== "OPEN") {
      throw new AppError(
        "Attendance session is closed and cannot be edited",
        400,
        "SESSION_CLOSED",
      );
    }

    // ✅ HOLIDAY VALIDATION: Block attendance editing on approved & active holidays
    const holidayMatch = await findBlockingHolidayException({
      collegeId,
      slotId: attendanceSession.slot_id,
      date: attendanceSession.lectureDate,
    });
    if (holidayMatch) {
      throw new AppError(
        buildHolidayBlockMessage(
          holidayMatch.holiday,
          holidayMatch.bounds.istDateStr,
        ),
        400,
        "ATTENDANCE_BLOCKED_HOLIDAY",
      );
    }

    if (exceptionInfo?.cancelled) {
      throw new AppError(
        buildCancelledBlockMessage(
          exceptionInfo.cancelled,
          exceptionInfo.bounds.istDateStr,
        ),
        400,
        "ATTENDANCE_BLOCKED_CANCELLED",
      );
    }

    if (
      !exceptionInfo?.teacherChange &&
      exceptionInfo?.slotDoc?.teacher_id &&
      exceptionInfo.slotDoc.teacher_id.toString() !== teacher._id.toString()
    ) {
      throw new AppError(
        "Access denied: You are no longer assigned as substitute for this class",
        403,
        "NOT_SUBJECT_TEACHER",
      );
    }

    // Validate all students belong to the session's course/college roster
    const validStudents = await Student.find({
      college_id: collegeId,
      course_id: attendanceSession.course_id,
      status: { $in: ["APPROVED", "ENROLLED"] },
    })
      .select("_id")
      .session(session);

    const validStudentIdSet = new Set(
      validStudents.map((s) => s._id.toString()),
    );

    // Also include students who already have an AttendanceRecord in this session
    const existingRecords = await AttendanceRecord.find({
      session_id: attendanceSession._id,
      college_id: collegeId,
    })
      .select("student_id")
      .session(session);

    existingRecords.forEach((r) => {
      if (r.student_id) {
        validStudentIdSet.add(r.student_id.toString());
      }
    });

    for (const item of attendance) {
      const studentIdStr = item.student_id.toString();
      if (!validStudentIdSet.has(studentIdStr)) {
        throw new AppError(
          `Student ${item.student_id} is not enrolled in this session's course roster`,
          400,
          "STUDENT_NOT_IN_ROSTER",
        );
      }
    }

    const operations = [];
    const timestamp = new Date();

    for (const item of attendance) {
      operations.push({
        updateOne: {
          filter: {
            session_id: attendanceSession._id,
            student_id: item.student_id,
            college_id: collegeId,
          },
          update: {
            $set: {
              status: item.status,
              lastModified: timestamp,
              lastModifiedBy: teacher._id,
            },
            $setOnInsert: {
              college_id: collegeId,
              session_id: attendanceSession._id,
              student_id: item.student_id,
              markedBy: teacher._id,
            },
          },
          upsert: true,
        },
      });
    }

    // Execute all operations in a single bulkWrite for atomicity
    const result = await AttendanceRecord.bulkWrite(operations, { session });

    // Recompute presentCount and absentCount from persisted AttendanceRecord documents
    const presentCount = await AttendanceRecord.countDocuments({
      session_id: attendanceSession._id,
      college_id: collegeId,
      status: "PRESENT",
    }).session(session);

    const absentCount = await AttendanceRecord.countDocuments({
      session_id: attendanceSession._id,
      college_id: collegeId,
      status: "ABSENT",
    }).session(session);

    const total = presentCount + absentCount;
    const percentage =
      total > 0 ? parseFloat(((presentCount / total) * 100).toFixed(1)) : 0;

    attendanceSession.presentCount = presentCount;
    attendanceSession.absentCount = absentCount;
    if (total > attendanceSession.totalStudents) {
      attendanceSession.totalStudents = total;
    }
    await attendanceSession.save({ session });

    // Commit transaction
    await session.commitTransaction();

    res.status(200).json({
      message: "Attendance updated successfully",
      updatedCount: result.modifiedCount + result.upsertedCount,
      summary: {
        total,
        present: presentCount,
        absent: absentCount,
        percentage,
      },
      timestamp,
    });
  } catch (error) {
    // Abort transaction on error
    await session.abortTransaction();

    // Handle duplicate key error gracefully (race condition)
    if (error.code === 11000) {
      return next(
        new AppError(
          "Duplicate attendance record detected. Please refresh and try again.",
          409,
          "DUPLICATE_ATTENDANCE_RECORD",
        ),
      );
    }
    next(error);
  } finally {
    session.endSession();
  }
};

/* =========================================================
   DELETE ATTENDANCE SESSION (Teacher only, OPEN only)
   DELETE /attendance/sessions/:sessionId
========================================================= */
exports.deleteAttendanceSession = async (req, res, next) => {
  try {
    const collegeId = req.college_id;

    // Resolve teacher
    const teacher = await Teacher.findOne({
      user_id: req.user.id,
      college_id: collegeId,
    });

    if (!teacher) {
      throw new AppError("Teacher profile not found", 403, "TEACHER_NOT_FOUND");
    }

    // Delete only own OPEN session
    const session = await AttendanceSession.findOneAndDelete({
      _id: req.params.sessionId,
      college_id: collegeId,
      teacher_id: teacher._id,
      status: "OPEN",
    });

    if (!session) {
      throw new AppError(
        "Cannot delete closed or invalid session",
        404,
        "SESSION_NOT_FOUND",
      );
    }

    // Remove related attendance records
    await AttendanceRecord.deleteMany({
      session_id: session._id,
    });

    res.status(200).json({
      message: "Attendance session deleted successfully",
    });
  } catch (error) {
    next(error);
  }
};

/* =========================================================
   CLOSE ATTENDANCE SESSION (Teacher only, OPEN only)
   PUT /attendance/sessions/:sessionId/close
========================================================= */
exports.closeAttendanceSession = async (req, res) => {
  try {
    const collegeId = req.college_id;

    // Resolve teacher
    const teacher = await Teacher.findOne({
      user_id: req.user.id,
      college_id: collegeId,
    });

    if (!teacher) {
      return res.status(403).json({
        message: "Teacher profile not found",
      });
    }

    // Find OPEN session owned by teacher
    const session = await AttendanceSession.findOne({
      _id: req.params.sessionId,
      college_id: collegeId,
      teacher_id: teacher._id, // ✅ FIX
      status: "OPEN",
    });

    if (!session) {
      return res.status(404).json({
        message: "Session not found or already closed",
      });
    }

    // Fetch all students for the course (include APPROVED and ENROLLED)
    const students = await Student.find({
      college_id: collegeId,
      course_id: session.course_id,
      status: { $in: ["APPROVED", "ENROLLED"] },
    }).select("_id");

    // Find present students
    const presentRecords = await AttendanceRecord.find({
      session_id: session._id,
    });

    const presentIds = presentRecords.map((r) => r.student_id.toString());

    // Auto-mark ABSENT
    const absentees = students
      .filter((s) => !presentIds.includes(s._id.toString()))
      .map((s) => ({
        college_id: collegeId,
        session_id: session._id,
        student_id: s._id,
        status: "ABSENT",
        markedBy: teacher._id,
      }));

    if (absentees.length > 0) {
      await AttendanceRecord.insertMany(absentees);
    }

    session.totalStudents = students.length;
    session.presentCount = presentIds.length;
    session.absentCount = absentees.length;
    session.status = "CLOSED";
    await session.save();

    res.status(200).json({
      message: "Attendance session closed successfully",
      totalStudents: students.length,
      present: presentIds.length,
      absent: absentees.length,
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

/* =========================================================
   GET ATTENDANCE RECORDS OF A SESSION
   GET /attendance/sessions/:sessionId/records
========================================================= */
exports.getAttendanceRecordsBySession = async (req, res) => {
  try {
    const collegeId = req.college_id;

    const records = await AttendanceRecord.find({
      session_id: req.params.sessionId,
      college_id: collegeId,
    })
      .populate("student_id", "fullName email")
      .populate({
        path: "markedBy",
        select: "name",
      })
      .sort({ createdAt: -1 });

    res.status(200).json(records);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

/* =========================================================
   GET TEACHER ATTENDANCE REPORT (PRODUCTION GRADE)
   GET /attendance/report
========================================================= */
exports.getAttendanceReport = async (req, res) => {
  try {
    const collegeId = req.college_id;
    const teacherId = req.teacher_id;

    const { courseId, subjectId, startDate, endDate } = req.query;

    /* ================= FETCH COLLEGE INFO ================= */
    const college = await College.findById(collegeId).select("name code");

    /* ================= MATCH CONDITIONS ================= */
    const match = {
      college_id: new mongoose.Types.ObjectId(collegeId),
      teacher_id: new mongoose.Types.ObjectId(teacherId),
    };

    if (courseId) {
      match.course_id = new mongoose.Types.ObjectId(courseId);
    }

    if (subjectId) {
      match.subject_id = new mongoose.Types.ObjectId(subjectId);
    }

    if (startDate && endDate) {
      match.lectureDate = {
        $gte: new Date(startDate),
        $lte: new Date(endDate),
      };
    }

    /* ================= FETCH SESSIONS ================= */
    const sessions = await AttendanceSession.find(match)
      .populate("subject_id", "name code")
      .populate("course_id", "name code")
      .sort({ lectureDate: -1 });

    const sessionIds = sessions.map((s) => s._id);

    /* ================= FETCH RECORDS ================= */
    const records = await AttendanceRecord.find({
      session_id: { $in: sessionIds },
    });

    /* ================= BUILD SESSION-WISE DATA ================= */
    const sessionReport = sessions.map((session) => {
      const sessionRecords = records.filter(
        (r) => r.session_id.toString() === session._id.toString(),
      );

      const total = sessionRecords.length;
      const present = sessionRecords.filter(
        (r) => r.status === "PRESENT",
      ).length;
      const absent = sessionRecords.filter((r) => r.status === "ABSENT").length;

      const percentage = total > 0 ? (present / total) * 100 : 0;

      return {
        _id: session._id,
        date: session.lectureDate,
        subject: session.subject_id?.name || "N/A",
        subjectCode: session.subject_id?.code || "N/A",
        course: session.course_id?.name || "N/A",
        lectureNumber: session.lectureNumber,
        totalStudents: total,
        present,
        absent,
        percentage,
      };
    });

    /* ================= SUMMARY ================= */
    const totalLectures = sessions.length;
    const totalStudents = records.length;
    const totalPresent = records.filter((r) => r.status === "PRESENT").length;
    const totalAbsent = records.filter((r) => r.status === "ABSENT").length;

    res.json({
      college: {
        name: college?.name || "N/A",
        code: college?.code || "N/A",
      },
      summary: {
        totalLectures,
        totalStudents,
        totalPresent,
        totalAbsent,
      },
      sessions: sessionReport,
    });
  } catch (error) {
    console.error("Attendance report error:", error);
    res.status(500).json({
      message: "Failed to load attendance report",
    });
  }
};

/* =========================================================
   GET STUDENT ATTENDANCE REPORT (PRODUCTION GRADE)
   GET /attendance/student
========================================================= */
function parseStudentReportFilters({ startDate, endDate, subjectId }) {
  let subjectObjectId = null;
  if (subjectId) {
    if (!mongoose.Types.ObjectId.isValid(String(subjectId))) {
      throw new AppError("Invalid subjectId", 400, "INVALID_SUBJECT_ID");
    }
    subjectObjectId = new mongoose.Types.ObjectId(String(subjectId));
  }

  let startBound = null;
  let endBound = null;
  if (startDate) {
    const bounds = getISTDayBounds(String(startDate));
    if (!bounds) {
      throw new AppError("Invalid startDate", 400, "INVALID_DATE_RANGE");
    }
    startBound = bounds.start;
  }
  if (endDate) {
    const bounds = getISTDayBounds(String(endDate));
    if (!bounds) {
      throw new AppError("Invalid endDate", 400, "INVALID_DATE_RANGE");
    }
    endBound = bounds.end;
  }
  if (startBound && endBound && startBound >= endBound) {
    throw new AppError(
      "Start date must be before or equal to end date",
      400,
      "INVALID_DATE_RANGE",
    );
  }

  return { subjectObjectId, startBound, endBound };
}

exports.getStudentAttendanceReport = async (req, res) => {
   try {
     const student = req.student;

     if (!student) {
       return res.status(404).json({ message: "Student not found" });
     }

     const { startDate, endDate, subjectId } = req.query;
     const { subjectObjectId, startBound, endBound } =
       parseStudentReportFilters({ startDate, endDate, subjectId });

     const dateFilter = {};
     if (startBound) dateFilter.$gte = startBound;
     if (endBound) dateFilter.$lt = endBound;
     const hasDateFilter = Boolean(startBound || endBound);

     const todayBounds = getISTDayBounds(new Date());
     const todayExprDateConditions = [
       { $gte: ["$session.lectureDate", todayBounds.start] },
       { $lt: ["$session.lectureDate", todayBounds.end] },
       ...(startBound ? [{ $gte: ["$session.lectureDate", startBound] }] : []),
       ...(endBound ? [{ $lt: ["$session.lectureDate", endBound] }] : []),
     ];

     const [reportData, todayData] = await Promise.all([
       AttendanceRecord.aggregate([
         {
           $match: {
             student_id: student._id,
             college_id: req.college_id,
           },
         },
         {
           $lookup: {
             from: "attendancesessions",
             localField: "session_id",
             foreignField: "_id",
             as: "session",
           },
         },
         { $unwind: "$session" },
         {
           $lookup: {
             from: "subjects",
             localField: "session.subject_id",
             foreignField: "_id",
             as: "subject",
           },
         },
         { $unwind: { path: "$subject", preserveNullAndEmptyArrays: true } },
         {
           $match: {
             ...(hasDateFilter ? { "session.lectureDate": dateFilter } : {}),
             ...(subjectObjectId ? { "session.subject_id": subjectObjectId } : {}),
           },
         },
         {
           $group: {
            _id: "$session._id",
            subjectId: { $first: "$subject._id" },
            subjectName: { $first: "$subject.name" },
            subjectCode: { $first: "$subject.code" },
            date: { $first: "$session.lectureDate" },
            lectureNumber: { $first: "$session.lectureNumber" },
            startTime: { $first: "$session.slotSnapshot.startTime" },
            endTime: { $first: "$session.slotSnapshot.endTime" },
            room: { $first: "$session.slotSnapshot.room" },
            teacher: { $first: "$session.slotSnapshot.teacher_name" },
            status: { $first: "$status" },
          },
        },
        { $sort: { date: -1 } },
      ]),
      AttendanceRecord.aggregate([
        {
          $match: {
            student_id: student._id,
            college_id: req.college_id,
          },
        },
        {
          $lookup: {
            from: "attendancesessions",
            localField: "session_id",
            foreignField: "_id",
            as: "session",
          },
        },
        { $unwind: "$session" },
         {
           $match: {
             $expr: {
               $and: [
                 { $eq: ["$session.college_id", req.college_id] },
                 { $eq: ["$session.department_id", student.department_id] },
                 { $eq: ["$session.course_id", student.course_id] },
                 ...(subjectObjectId ? [{ $eq: ["$session.subject_id", subjectObjectId] }] : []),
                 ...todayExprDateConditions,
               ],
             },
           },
         },
        {
          $lookup: {
            from: "subjects",
            localField: "session.subject_id",
            foreignField: "_id",
            as: "subject",
          },
        },
        { $unwind: { path: "$subject", preserveNullAndEmptyArrays: true } },
        {
          $group: {
            _id: "$session._id",
            subjectId: { $first: "$subject._id" },
            subjectName: { $first: "$subject.name" },
            subjectCode: { $first: "$subject.code" },
            date: { $first: "$session.lectureDate" },
            lectureNumber: { $first: "$session.lectureNumber" },
            startTime: { $first: "$session.slotSnapshot.startTime" },
            endTime: { $first: "$session.slotSnapshot.endTime" },
            room: { $first: "$session.slotSnapshot.room" },
            teacher: { $first: "$session.slotSnapshot.teacher_name" },
            status: { $first: "$status" },
          },
        },
      ]),
    ]);

    const sessionReport = reportData.map((item) => ({
      sessionId: item._id,
      subjectId: item.subjectId || null,
      date: item.date,
      subject: item.subjectName || "Unknown",
      subjectCode: item.subjectCode || "N/A",
      lectureNumber: item.lectureNumber,
      startTime: item.startTime || "N/A",
      endTime: item.endTime || "N/A",
      room: item.room || "N/A",
      teacher: item.teacher || "N/A",
      status: item.status,
    }));

    const subjectMap = {};
    let total = 0;
    let present = 0;
    let absent = 0;

    for (const item of reportData) {
      total++;
      if (item.status === "PRESENT") present++;
      if (item.status === "ABSENT") absent++;

      const sid = (item.subjectId || "").toString();
      if (!sid) continue;

      if (!subjectMap[sid]) {
        subjectMap[sid] = {
          _id: sid,
          subject: item.subjectName || "Unknown",
          code: item.subjectCode || "N/A",
          total: 0,
          present: 0,
          absent: 0,
        };
      }

      subjectMap[sid].total++;
      if (item.status === "PRESENT") subjectMap[sid].present++;
      if (item.status === "ABSENT") subjectMap[sid].absent++;
    }

    const subjectBreakdown = Object.values(subjectMap).map((sub) => {
      const percentage =
        sub.total > 0 ? Number(((sub.present / sub.total) * 100).toFixed(2)) : 0;
      return {
        ...sub,
        percentage,
        warning: percentage < 75,
      };
    });

    const todayReport = todayData.map((item) => ({
      sessionId: item._id,
      subjectId: item.subjectId || null,
      date: item.date,
      subject: item.subjectName || "Unknown",
      subjectCode: item.subjectCode || "N/A",
      lectureNumber: item.lectureNumber,
      startTime: item.startTime || "N/A",
      endTime: item.endTime || "N/A",
      room: item.room || "Room not assigned",
      teacher: item.teacher || "N/A",
      status: item.status,
    }));

    res.json({
      summary: {
        totalLectures: total,
        present,
        absent,
        percentage:
          total > 0 ? Number(((present / total) * 100).toFixed(2)) : 0,
      },
      sessions: sessionReport,
      subjectWise: subjectBreakdown,
      today: todayReport,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return res.status(error.statusCode).json({
        message: error.message,
        code: error.code,
      });
    }
    console.error(error);
    res.status(500).json({
      message: "Failed to load attendance report",
    });
  }
};

/* =========================================================
  GET TEACHER'S COURSES FOR ATTENDANCE REPORT (PRODUCTION GRADE)
========================================================= */
exports.getTeacherCourses = async (req, res) => {
  try {
    const collegeId = req.college_id;

    const teacher = await Teacher.findOne({
      user_id: req.user.id, // ✅ FIXED
      college_id: collegeId, // ✅ VERY IMPORTANT
    });

    if (!teacher) {
      console.log(
        "[getTeacherCourses] Teacher not found for user:",
        req.user.id,
      );
      return res.status(404).json({
        message: "Teacher not found",
      });
    }

    console.log("[getTeacherCourses] Teacher found:", teacher.name);
    console.log("[getTeacherCourses] Teacher courses array:", teacher.courses);
    console.log(
      "[getTeacherCourses] Teacher courses length:",
      teacher.courses?.length,
    );

    if (!teacher.courses || teacher.courses.length === 0) {
      console.log("[getTeacherCourses] No courses assigned to teacher");
      return res.json([]);
    }

    const courses = await Course.find({
      _id: { $in: teacher.courses },
      college_id: collegeId,
    }).select("name code");

    console.log("[getTeacherCourses] Courses from DB:", courses);
    console.log("[getTeacherCourses] Courses found:", courses.length);

    // Return courses array directly (frontend expects array)
    res.json(courses);
  } catch (error) {
    console.error("Fetch courses error:", error);
    res.status(500).json({
      message: "Failed to fetch courses",
    });
  }
};

/* =========================================================
  GET TEACHER'S SUBJECTS FOR ATTENDANCE REPORT (PRODUCTION GRADE)
========================================================= */
exports.getTeacherSubjectsByCourse = async (req, res) => {
  try {
    const { courseId } = req.params;
    const collegeId = req.college_id;

    console.log("[getTeacherSubjectsByCourse] courseId:", courseId);
    console.log("[getTeacherSubjectsByCourse] collegeId:", collegeId);

    const teacher = await Teacher.findOne({
      user_id: req.user.id,
      college_id: collegeId,
    });

    if (!teacher) {
      console.log("[getTeacherSubjectsByCourse] Teacher not found");
      return res.status(403).json({ message: "Teacher not found" });
    }

    console.log(
      "[getTeacherSubjectsByCourse] Teacher found:",
      teacher.name,
      "ID:",
      teacher._id,
    );
    console.log("[getTeacherSubjectsByCourse] Querying subjects with:", {
      college_id: collegeId,
      course_id: courseId,
      teacher_id: teacher._id,
    });

    // Fetch subjects from Subject collection
    // Option 1: Try with teacher_id filter first (most specific)
    let subjects = await Subject.find({
      college_id: collegeId,
      course_id: courseId,
      teacher_id: teacher._id,
      status: "ACTIVE",
    }).select("_id name code");

    console.log(
      "[getTeacherSubjectsByCourse] Subjects with teacher_id filter:",
      subjects.length,
    );

    // Option 2: If no subjects found, try without teacher_id filter
    // This handles cases where subjects are linked to course but not directly to teacher
    if (subjects.length === 0) {
      console.log(
        "[getTeacherSubjectsByCourse] No subjects found with teacher_id, trying without teacher filter...",
      );
      subjects = await Subject.find({
        college_id: collegeId,
        course_id: courseId,
        status: "ACTIVE",
      }).select("_id name code");
      console.log(
        "[getTeacherSubjectsByCourse] Subjects without teacher_id filter:",
        subjects.length,
      );
    }

    console.log("[getTeacherSubjectsByCourse] Raw subjects from DB:", subjects);
    console.log(
      "[getTeacherSubjectsByCourse] Subjects found:",
      subjects.length,
    );

    // Return subjects array directly (frontend expects array)
    res.json(subjects);
  } catch (error) {
    console.error("[getTeacherSubjectsByCourse] Error:", error);
    res.status(500).json({ message: error.message });
  }
};

/* =========================================================
   GET TODAY'S SLOTS FOR TEACHER/HOD (FOR ATTENDANCE)
   GET /attendance/today-slots
   Purpose: Show slots for today where teacher/HOD can start attendance
   - TEACHER: Only their own slots
   - HOD: All slots in their department
========================================================= */
exports.getTodaySlotsForTeacher = async (req, res, next) => {
  try {
    const collegeId = req.college_id;
    const userId = req.user.id;

    // Resolve teacher
    const teacher = await Teacher.findOne({
      user_id: userId,
      college_id: collegeId,
    });

    if (!teacher) {
      throw new AppError("Teacher profile not found", 404, "TEACHER_NOT_FOUND");
    }

    // Check if user is HOD of their department
    const isHod = await Department.findOne({
      _id: teacher.department_id,
      hod_id: teacher._id,
    });

    // Get today's IST date bounds and weekday name
    const istBounds = getISTDayBounds(new Date());
    const todayDayName = istBounds.dayName;
    const todayStr = istBounds.istDateStr;

    console.log(`📅 Today (IST): ${todayStr} (${todayDayName})`);
    console.log(`📊 User role: ${req.user.role}, Is HOD: ${!!isHod}`);

    const substituteAssignmentsToday = await TimetableException.find({
      college_id: collegeId,
      type: "TEACHER_CHANGE",
      status: "APPROVED",
      isActive: true,
      substituteTeacher: teacher._id,
      exceptionDate: { $gte: istBounds.start, $lt: istBounds.end },
    })
      .select("slot_id")
      .lean();

    const substituteSlotIds = substituteAssignmentsToday
      .map((e) => e.slot_id)
      .filter(Boolean);

    // Build query based on role (include today's approved substitute slots)
    const slotQuery = isHod
      ? {
          college_id: collegeId,
          day: todayDayName,
          ...(substituteSlotIds.length > 0
            ? {
                $or: [
                  { department_id: teacher.department_id },
                  { _id: { $in: substituteSlotIds } },
                ],
              }
            : { department_id: teacher.department_id }),
        }
      : {
          college_id: collegeId,
          day: todayDayName,
          ...(substituteSlotIds.length > 0
            ? {
                $or: [
                  { teacher_id: teacher._id },
                  { _id: { $in: substituteSlotIds } },
                ],
              }
            : { teacher_id: teacher._id }),
        };

    const slots = await TimetableSlot.find(slotQuery)
      .populate("subject_id", "name code")
      .populate("teacher_id", "name")
      .populate("timetable_id", "name status semester academicYear customizedWeeks")
      .populate("course_id", "name")
      .sort({ startTime: 1 });

    // Filter only slots from PUBLISHED timetables and active for today's week
    const publishedSlots = filterSlotsForDateAcrossTimetables(
      slots.filter((slot) => slot.timetable_id?.status === "PUBLISHED"),
      today,
    );

    const publishedTimetableIds = [
      ...new Set(
        publishedSlots
          .map((slot) => slot.timetable_id?._id?.toString())
          .filter(Boolean),
      ),
    ];

    const todayExceptions = publishedTimetableIds.length
      ? await TimetableException.find({
          college_id: collegeId,
          timetable_id: { $in: publishedTimetableIds },
          type: { $in: ["HOLIDAY", "CANCELLED", "TEACHER_CHANGE"] },
          status: { $in: ["APPROVED", "COMPLETED"] },
          isActive: true,
          exceptionDate: { $gte: istBounds.start, $lt: istBounds.end },
        })
          .select(
            "timetable_id slot_id type status reason exceptionDate substituteTeacher reassignedExceptionId",
          )
          .populate("substituteTeacher", "name")
          .lean()
      : [];

    // Check if attendance session already exists for each slot
    const slotsWithSessionStatus = await Promise.all(
      publishedSlots.map(async (slot) => {
        const slotTimetableId = slot.timetable_id?._id?.toString();
        const slotIdStr = slot._id.toString();
        const matchedHoliday =
          todayExceptions.find(
            (exc) =>
              exc.type === "HOLIDAY" &&
              exc.status === "APPROVED" &&
              exc.timetable_id?.toString() === slotTimetableId &&
              exc.slot_id?.toString() === slotIdStr,
          ) ||
          todayExceptions.find(
            (exc) =>
              exc.type === "HOLIDAY" &&
              exc.status === "APPROVED" &&
              exc.timetable_id?.toString() === slotTimetableId &&
              !exc.slot_id,
          ) ||
          null;

        const matchedSubstitute =
          todayExceptions.find(
            (exc) =>
              exc.type === "TEACHER_CHANGE" &&
              exc.status === "APPROVED" &&
              exc.timetable_id?.toString() === slotTimetableId &&
              exc.slot_id?.toString() === slotIdStr,
          ) || null;

        const matchedCancelled = !matchedSubstitute
          ? todayExceptions.find(
              (exc) =>
                exc.type === "CANCELLED" &&
                (exc.status === "APPROVED" ||
                  (exc.status === "COMPLETED" && exc.reassignedExceptionId)) &&
                exc.timetable_id?.toString() === slotTimetableId &&
                exc.slot_id?.toString() === slotIdStr,
            ) ||
            todayExceptions.find(
              (exc) =>
                exc.type === "CANCELLED" &&
                (exc.status === "APPROVED" ||
                  (exc.status === "COMPLETED" && exc.reassignedExceptionId)) &&
                exc.timetable_id?.toString() === slotTimetableId &&
                !exc.slot_id,
            ) ||
            null
          : null;

        const subTeacherId = matchedSubstitute
          ? (
              matchedSubstitute.substituteTeacher?._id ||
              matchedSubstitute.substituteTeacher
            )?.toString()
          : null;
        const isSubstitute = Boolean(
          matchedSubstitute && subTeacherId === teacher._id.toString(),
        );
        const isReplacedTeacher = Boolean(
          matchedSubstitute && subTeacherId !== teacher._id.toString(),
        );

        // Check for existing sessions today for this slot
        const existingSessions = await AttendanceSession.find({
          college_id: collegeId,
          slot_id: slot._id,
          lectureDate: {
            $gte: istBounds.start,
            $lt: istBounds.end,
          },
        });

        const hasOpenSession = existingSessions.some(
          (s) => s.status === "OPEN",
        );
        const hasClosedSession = existingSessions.some(
          (s) => s.status === "CLOSED",
        );
        const sessionCount = existingSessions.length;

        const slotObj = slot.toObject();
        if (matchedSubstitute?.substituteTeacher) {
          slotObj.teacher_id = matchedSubstitute.substituteTeacher;
        }

        const exceptionPayload = matchedHoliday
          ? {
              exceptionId: matchedHoliday._id,
              type: "HOLIDAY",
              reason: matchedHoliday.reason,
            }
          : matchedCancelled
            ? {
                exceptionId: matchedCancelled._id,
                type: "CANCELLED",
                reason: matchedCancelled.reason,
              }
            : matchedSubstitute
              ? {
                  exceptionId: matchedSubstitute._id,
                  type: "TEACHER_CHANGE",
                  reason: matchedSubstitute.reason,
                  substituteTeacher: matchedSubstitute.substituteTeacher,
                }
              : null;

        return {
          ...slotObj,
          canStartAttendance:
            !matchedHoliday &&
            !matchedCancelled &&
            !isReplacedTeacher &&
            !hasOpenSession &&
            !hasClosedSession,
          hasOpenSession,
          hasClosedSession,
          isHoliday: Boolean(matchedHoliday),
          isCancelled: Boolean(matchedCancelled),
          isSubstitute,
          isReplaced: isReplacedTeacher,
          holidayReason: matchedHoliday?.reason || null,
          cancelledReason: matchedCancelled?.reason || null,
          status: matchedHoliday
            ? "HOLIDAY"
            : matchedCancelled
              ? "CANCELLED"
              : "SCHEDULED",
          exception: exceptionPayload,
          sessionCount,
          message: matchedHoliday
            ? buildHolidayBlockMessage(matchedHoliday, todayStr)
            : matchedCancelled
              ? buildCancelledBlockMessage(matchedCancelled, todayStr)
              : isReplacedTeacher
                ? buildReplacedTeacherBlockMessage(matchedSubstitute, todayStr)
                : hasOpenSession
                  ? "Attendance session already open"
                  : hasClosedSession
                    ? `Attendance already closed (${sessionCount} sessions)`
                    : "Can start attendance",
        };
      }),
    );

    res.json({
      today: todayStr,
      dayName: todayDayName,
      totalSlots: slotsWithSessionStatus.length,
      availableForAttendance: slotsWithSessionStatus.filter(
        (s) => s.canStartAttendance,
      ).length,
      slots: slotsWithSessionStatus,
    });
  } catch (error) {
    next(error);
  }
};

/* =========================================================
   GET STUDENT ATTENDANCE REPORT AS PDF
   GET /attendance/student/report
   Purpose: Generate and download attendance report as PDF
========================================================= */
exports.getStudentAttendanceReportPDF = async (req, res, next) => {
  try {
    const student = req.student;

    if (!student) {
      return res.status(404).json({ message: "Student not found" });
    }

    const { startDate, endDate, subjectId } = req.query;
    const { subjectObjectId, startBound, endBound } =
      parseStudentReportFilters({ startDate, endDate, subjectId });

    // Fetch college info
    const college = await College.findById(student.college_id).select(
      "name code address",
    );

    // Fetch student info
    const studentInfo = await Student.findById(student._id)
      .populate("department_id", "name code")
      .populate("course_id", "name code");

    const sessionQuery = {
      college_id: student.college_id,
      department_id: student.department_id?._id || student.department_id,
      course_id: student.course_id?._id || student.course_id,
    };

    if (startBound || endBound) {
      sessionQuery.lectureDate = {
        ...(startBound && { $gte: startBound }),
        ...(endBound && { $lt: endBound }),
      };
    }

    if (subjectObjectId) {
      sessionQuery.subject_id = subjectObjectId;
    }

    const sessions = await AttendanceSession.find(sessionQuery)
      .populate("subject_id", "name code")
      .sort({ lectureDate: 1 });

    const sessionIds = sessions.map((s) => s._id);

    const records = await AttendanceRecord.find({
      session_id: { $in: sessionIds },
      student_id: student._id,
    });

    const sessionReport = sessions.map((session) => {
      const record = records.find(
        (r) => r.session_id.toString() === session._id.toString(),
      );
      return {
        date: session.lectureDate,
        subject: session.subject_id?.name || "Unknown",
        subjectCode: session.subject_id?.code || "N/A",
        lectureNumber: session.lectureNumber,
        startTime: session.slotSnapshot?.startTime || "N/A",
        endTime: session.slotSnapshot?.endTime || "N/A",
        room: session.slotSnapshot?.room || "N/A",
        teacher: session.slotSnapshot?.teacher_name || "N/A",
        status: record?.status || "-",
      };
    });

    // Calculate summary
    let total = records.length;
    let present = records.filter((r) => r.status === "PRESENT").length;
    let absent = records.filter((r) => r.status === "ABSENT").length;
    const percentage = total > 0 ? ((present / total) * 100).toFixed(2) : 0;

    // Subject-wise breakdown
    const subjectMap = {};
    records.forEach((record) => {
      if (!record.status) return;

      const session = sessions.find(
        (s) => s._id.toString() === record.session_id.toString(),
      );
      if (!session) return;

      const sid = session.subject_id?._id?.toString();
      if (!sid) return;

      if (!subjectMap[sid]) {
        subjectMap[sid] = {
          subject: session.subject_id?.name || "Unknown",
          code: session.subject_id?.code || "N/A",
          total: 0,
          present: 0,
          absent: 0,
        };
      }

      subjectMap[sid].total++;
      if (record.status === "PRESENT") subjectMap[sid].present++;
      if (record.status === "ABSENT") subjectMap[sid].absent++;
    });

    const subjectBreakdown = Object.values(subjectMap).map((sub) => {
      const percentage =
        sub.total > 0 ? ((sub.present / sub.total) * 100).toFixed(2) : 0;
      return {
        ...sub,
        percentage,
        warning: parseFloat(percentage) < 75,
      };
    });

    // Create PDF document
    const doc = new PDFDocument({
      size: "A4",
      margins: { top: 50, bottom: 50, left: 40, right: 40 },
    });

    // Set response headers
    const fileName = `attendance-report-${student._id}-${new Date().toISOString().split("T")[0]}.pdf`;
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);

    // Pipe PDF to response
    doc.pipe(res);

    // ==================== PDF CONTENT ====================

    // Header - College Name
    doc
      .fontSize(18)
      .font("Helvetica-Bold")
      .text(college?.name || "College", { align: "center" })
      .moveDown(0.5);

    if (college?.address) {
      doc
        .fontSize(10)
        .font("Helvetica")
        .text(college.address, { align: "center" })
        .moveDown(0.5);
    }

    // Title
    doc
      .moveDown(1)
      .fontSize(16)
      .font("Helvetica-Bold")
      .text("Student Attendance Report", { align: "center" })
      .moveDown(1);

    // Student Information
    doc
      .fontSize(11)
      .font("Helvetica-Bold")
      .text("Student Information:", { underline: true })
      .moveDown(0.3);

    doc
       .font("Helvetica")
       .fontSize(10)
       .text(`Name: ${studentInfo?.fullName || studentInfo?.name || "N/A"}`)
       .text(`Email: ${studentInfo?.email || "N/A"}`)
      .text(
        `Department: ${studentInfo?.department_id?.name || "N/A"} (${studentInfo?.department_id?.code || "N/A"})`,
      )
      .text(
        `Course: ${studentInfo?.course_id?.name || "N/A"} (${studentInfo?.course_id?.code || "N/A"})`,
      )
      .moveDown(0.5);

    // Report Period
    if (startDate && endDate) {
      doc.text(
        `Report Period: ${new Date(startDate).toLocaleDateString()} to ${new Date(endDate).toLocaleDateString()}`,
      );
    } else {
      doc.text(`Report Period: All Time`);
    }
    doc.text(`Generated On: ${new Date().toLocaleString()}`);
    doc.moveDown(1);

    // Summary Section
    doc
      .fontSize(12)
      .font("Helvetica-Bold")
      .text("Attendance Summary:", { underline: true })
      .moveDown(0.5);

    doc
      .font("Helvetica")
      .fontSize(10)
      .text(`Total Lectures: ${total}`)
      .text(`Present: ${present}`)
      .text(`Absent: ${absent}`)
      .text(`Attendance Percentage: ${percentage}%`)
      .moveDown(0.5);

    // Attendance Status
    const statusText =
      parseFloat(percentage) >= 75 ? "ELIGIBLE" : "NOT ELIGIBLE";
    doc
      .font("Helvetica-Bold")
      .text(
        `Exam Eligibility: ${statusText} (Minimum 75% required)`,
      );
    doc.moveDown(1);

    // Subject-wise Breakdown
    doc
      .fontSize(12)
      .font("Helvetica-Bold")
      .text("Subject-wise Breakdown:", { underline: true })
      .moveDown(0.5);

    subjectBreakdown.forEach((sub, index) => {
      const warningSymbol = sub.warning ? " ⚠" : " ✓";
      doc
        .font("Helvetica-Bold")
        .fontSize(10)
        .text(`${index + 1}. ${sub.subject} (${sub.code})`, {
          continued: true,
        });
      doc
        .font("Helvetica")
        .text(
          ` - Total: ${sub.total}, Present: ${sub.present}, Absent: ${sub.absent}, Percentage: ${sub.percentage}%${warningSymbol}`,
        );
    });
    doc.moveDown(1);

    // Session-wise Details (Table)
    doc
      .fontSize(12)
      .font("Helvetica-Bold")
      .text("Session-wise Details:", { underline: true })
      .moveDown(0.5);

    // Table headers
    const tableTop = doc.y;
    const tableLeft = 40;
    const colWidths = [60, 100, 50, 85, 50]; // Date, Subject, Lecture, Time, Status

    // Header row background
    doc
      .font("Helvetica-Bold")
      .fontSize(9)
      .text("Date", tableLeft, tableTop, {
        width: colWidths[0],
        align: "center",
      })
      .text("Subject", tableLeft + colWidths[0], tableTop, {
        width: colWidths[1],
        align: "center",
      })
       .text("Lecture", tableLeft + colWidths[0] + colWidths[1], tableTop, {
        width: colWidths[2],
        align: "center",
      })
      .text(
        "Time",
        tableLeft + colWidths[0] + colWidths[1] + colWidths[2],
        tableTop,
        {
          width: colWidths[3],
          align: "center",
        },
      )
      .text(
        "Status",
        tableLeft + colWidths[0] + colWidths[1] + colWidths[2] + colWidths[3],
        tableTop,
        {
          width: colWidths[4],
          align: "center",
        },
      );

    doc.moveDown(0.5);

    // Table rows
    let rowY = doc.y;
    sessionReport.slice(0, 100).forEach((session, index) => {
      // Limit to 100 rows to prevent extremely long PDFs
      const yPos = rowY + index * 18;

      // Alternate row colors
      if (index % 2 === 0) {
        doc
          .rect(
            tableLeft,
            yPos,
            colWidths.reduce((a, b) => a + b, 0),
            16,
          )
          .fill("#e8ecf0");
      }

      const dateStr = new Date(session.date).toLocaleDateString();
      const timeStr = `${session.startTime} - ${session.endTime}`;
      const statusSymbol =
        session.status === "PRESENT"
          ? "✓"
          : session.status === "ABSENT"
            ? "✗"
            : "-";

      doc
        .font("Helvetica")
        .fontSize(9)
        .fill("black")
        .text(dateStr, tableLeft, yPos + 4, {
          width: colWidths[0],
          align: "center",
        })
        .text(session.subject, tableLeft + colWidths[0], yPos + 4, {
          width: colWidths[1],
          align: "left",
        })
        .text(
          session.lectureNumber.toString(),
          tableLeft + colWidths[0] + colWidths[1],
          yPos + 4,
          {
            width: colWidths[2],
            align: "center",
          },
        )
        .text(
          timeStr,
          tableLeft + colWidths[0] + colWidths[1] + colWidths[2],
          yPos + 4,
          {
            width: colWidths[3],
            align: "center",
          },
        )
        .text(
          `${statusSymbol} ${session.status}`,
          tableLeft + colWidths[0] + colWidths[1] + colWidths[2] + colWidths[3],
          yPos + 4,
          {
            width: colWidths[4],
            align: "center",
          },
        );
    });

    // Footer
    const pageCount = doc.bufferedPageRange();
    for (let i = 0; i < pageCount.count; i++) {
      doc.switchToPage(i);
      doc
        .fontSize(8)
        .font("Helvetica")
        .text(`Page ${i + 1} of ${pageCount.count}`, 0, doc.page.height - 30, {
          width: doc.page.width,
          align: "center",
        });
    }

    // Finalize PDF
    doc.end();
  } catch (error) {
    console.error("Student attendance PDF report error:", error);
    res.status(500).json({
      message: "Failed to generate attendance report PDF",
      error: error.message,
    });
  }
};

module.exports = exports;
