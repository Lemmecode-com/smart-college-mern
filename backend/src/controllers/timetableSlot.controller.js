const TimetableSlot = require("../models/timetableSlot.model");
const Timetable = require("../models/timetable.model");
const TimetableException = require("../models/timetableException.model");
const Department = require("../models/department.model");
const Teacher = require("../models/teacher.model");
const Subject = require("../models/subject.model");
const AppError = require("../utils/AppError");
const { assertTimetableMutable } = require("../utils/timetableLifecycle.util");
const { isValidSlotType } = require("../utils/constants");
const { cache: scheduleCache } = require("../services/scheduleCache.service");
const { findTeacherConflictSlot } = require("../services/exceptionValidation.service");
const {
  normalizeWeekStartDate,
  ensureWeekMaterialized,
} = require("../utils/timetableWeek.util");

/**
 * ADD SLOT (HOD ONLY)
 * STRICT VALIDATION: Slot teacher MUST match subject teacher
 */
exports.addSlot = async (req, res, next) => {
  try {
    const {
      timetable_id,
      semester,
      day,
      startTime,
      endTime,
      subject_id,
      teacher_id,
      room,
      slotType,
      division,
      weekStartDate: rawWeekStartDate,
    } = req.body;

    const weekStartDate = rawWeekStartDate
      ? normalizeWeekStartDate(rawWeekStartDate)
      : null;
    if (rawWeekStartDate && !weekStartDate) {
      throw new AppError("Invalid weekStartDate", 400, "INVALID_WEEK_START_DATE");
    }

    const normalizedSlotDivision = division?.trim().toUpperCase() || null;
    const normalizedRoom =
      room !== undefined && room !== null ? String(room).trim().toUpperCase() : room;

    const collegeId = req.college_id;

    /* ================= REQUIRED FIELDS ================= */
    if (
      !timetable_id ||
      !day ||
      !startTime ||
      !endTime ||
      !subject_id ||
      !teacher_id
    ) {
      throw new AppError("Required fields are missing", 400, "MISSING_FIELDS");
    }

    if (startTime >= endTime) {
      throw new AppError("Start time must be before end time", 400, "INVALID_TIME");
    }

/* ================= SLOT TYPE VALIDATION ================= */
  // Explicit validation so invalid values return a clear HTTP 400
  // instead of relying on the Mongoose enum ValidationError.
  if (slotType && !isValidSlotType(slotType)) {
    throw new AppError("Invalid slot type.", 400, "INVALID_SLOT_TYPE");
  }

  /* ================= AUTHORIZATION: HOD ONLY ================= */
  if (req.user.role !== "HOD") {
    throw new AppError("Only HOD can add timetable slots", 403, "HOD_ONLY");
  }

  /* ================= TIMETABLE ================= */
    const timetable = await Timetable.findOne({
      _id: timetable_id,
      college_id: collegeId,
    });

    if (!timetable) {
      throw new AppError("Timetable not found", 404, "TIMETABLE_NOT_FOUND");
    }

    assertTimetableMutable(timetable, "slot");

    /* ================= SUBJECT VALIDATION ================= */
    const subject = await Subject.findOne({
      _id: subject_id,
      course_id: timetable.course_id,
      college_id: collegeId,
    });

    if (!subject) {
      throw new AppError("Subject does not belong to this course", 404, "SUBJECT_NOT_FOUND");
    }

    /* ================= SEMESTER VALIDATION ================= */
    // The subject's semester must match the timetable's semester.
    // Prevents assigning Semester 1 subjects to a Semester 2 timetable.
    if (Number(subject.semester) !== Number(timetable.semester)) {
      throw new AppError(
        `Subject "${subject.name}" belongs to semester ${subject.semester}, but the timetable is for semester ${timetable.semester}. Only subjects from semester ${timetable.semester} can be assigned.`,
        400,
        "SUBJECT_SEMESTER_MISMATCH"
      );
    }

    /* ================= TEACHER VALIDATION ================= */
    const teacher = await Teacher.findOne({
      _id: teacher_id,
      college_id: collegeId,
      department_id: timetable.department_id,
    });

    if (!teacher) {
      throw new AppError("Teacher does not belong to this department", 404, "TEACHER_NOT_FOUND");
    }

    /* ================= STRICT VALIDATION: TEACHER MUST MATCH SUBJECT ================= */
    // ✅ CRITICAL: Slot's teacher MUST be the same as subject's assigned teacher
    const assignedSubjectTeacherId = subject.teacher_id?._id || subject.teacher_id;
    if (!assignedSubjectTeacherId) {
      throw new AppError(
        `Subject "${subject.name}" does not have an assigned teacher yet. Please assign a teacher to this subject first.`,
        400,
        "SUBJECT_TEACHER_NOT_ASSIGNED",
      );
    }
    if (assignedSubjectTeacherId.toString() !== teacher._id.toString()) {
      const assignedTeacher = subject.teacher_id?.name
        ? subject.teacher_id
        : await Teacher.findOne({
            _id: assignedSubjectTeacherId,
            college_id: collegeId,
          })
            .select("name")
            .lean();
      const assignedTeacherName = assignedTeacher?.name || "another teacher";
      throw new AppError(
        `Invalid teacher assignment: Subject "${subject.name}" is assigned to ${assignedTeacherName}, but slot is assigned to ${teacher.name}. Only the subject's assigned teacher can teach this slot.`,
        403,
        "TEACHER_SUBJECT_MISMATCH",
      );
    }

    console.log(`✅ Teacher validation passed: ${teacher.name} is assigned to ${subject.name}`);

    /* ================= DIVISION CONSISTENCY CHECK ================= */
    if (normalizedSlotDivision && timetable.division && normalizedSlotDivision !== timetable.division) {
      throw new AppError(
        `Slot division "${normalizedSlotDivision}" does not match timetable division "${timetable.division}"`,
        400,
        "DIVISION_MISMATCH",
      );
    }

    const slotDivision = normalizedSlotDivision || timetable.division || null;

    if (weekStartDate) {
      await ensureWeekMaterialized({
        TimetableSlot,
        Timetable,
        timetable,
        weekStartDate,
        collegeId,
      });
    }

    /* ================= TIMETABLE TIME CONFLICT ================= */
    const timeConflictQuery = {
      college_id: collegeId,
      timetable_id,
      day,
      $expr: {
        $and: [
          { $lt: ["$startTime", endTime] },
          { $gt: ["$endTime", startTime] },
        ],
      },
    };
    if (weekStartDate) {
      timeConflictQuery.weekStartDate = weekStartDate;
    } else {
      timeConflictQuery.$or = [
        { weekStartDate: null },
        { weekStartDate: { $exists: false } },
      ];
    }
    const timeConflict = await TimetableSlot.findOne(timeConflictQuery);

    if (timeConflict) {
      return res.status(409).json({
        message: "Time slot conflict detected",
      });
    }

    /* ================= TEACHER DOUBLE BOOKING ================= */
    // Scoped to the target timetable's active academic context (semester +
    // academicYear, DRAFT/PUBLISHED only) and target week when provided.
    const teacherConflict = await findTeacherConflictSlot({
      collegeId: collegeId,
      teacherId: teacher_id,
      day,
      startTime,
      endTime,
      academicYear: timetable.academicYear,
      semester: timetable.semester,
      weekStartDate,
    });

    if (teacherConflict) {
      return res.status(409).json({
        message: "Teacher already assigned at this time",
      });
    }

    /* ================= CREATE SLOT ================= */
    const slot = await TimetableSlot.create({
      college_id: collegeId,
      timetable_id,
      department_id: timetable.department_id,
      course_id: timetable.course_id,
      subject_id,
      teacher_id,
      semester,
      day,
      startTime,
      endTime,
      room: normalizedRoom,
      slotType,
      division: slotDivision,
      ...(weekStartDate ? { weekStartDate } : {}),
    });

    if (weekStartDate && typeof Timetable.updateOne === "function") {
      await Timetable.updateOne(
        { _id: timetable_id, college_id: collegeId },
        { $addToSet: { customizedWeeks: weekStartDate } },
      );
    }

    // Invalidate schedule cache so the next student request rebuilds from MongoDB.
    // Called after DB write succeeds — never before.
    scheduleCache.invalidateTimetable(timetable_id);

    res.status(201).json({
      message: "Slot added successfully",
      slot,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return res.status(error.statusCode).json({ success: false, message: error.message, code: error.code });
    }
    // Handle Mongoose validation errors (e.g., enum) without leaking internals
    if (error.name === "ValidationError") {
      return res.status(400).json({ success: false, message: "Validation failed. Please check your input." });
    }
    console.error("Add Slot Error:", error);
    res.status(500).json({ success: false, message: "Failed to add slot" });
  }
};

/**
 * UPDATE Slot
 * STRICT VALIDATION: Cannot change teacher to someone other than subject's teacher
 */
exports.updateSlot = async (req, res, next) => {
  try {
    const { slotId } = req.params;

    if (!slotId) {
      throw new AppError("Slot ID is required", 400, "MISSING_ID");
    }

    /* STEP 1: Find slot */
    const slot = await TimetableSlot.findOne({ _id: slotId, college_id: req.college_id });
    if (!slot) {
      throw new AppError("Slot not found", 404, "SLOT_NOT_FOUND");
    }

    /* STEP 2: Find timetable */
    const timetable = await Timetable.findOne({ _id: slot.timetable_id, college_id: req.college_id });
    if (!timetable) {
      throw new AppError("Timetable not found", 404, "TIMETABLE_NOT_FOUND");
    }

    assertTimetableMutable(timetable, "slot");

    /* STEP 3: Verify Teacher */
    const teacher = await Teacher.findOne({ user_id: req.user.id, college_id: req.college_id });
    if (!teacher) {
      throw new AppError("Teacher profile not found", 404, "TEACHER_NOT_FOUND");
    }

    /* STEP 4: Verify HOD */
    const department = await Department.findOne({
      _id: timetable.department_id,
      hod_id: teacher._id,
      college_id: req.college_id,
    });

    if (!department) {
      throw new AppError("Access denied: Only HOD can update timetable slots", 403, "HOD_ONLY");
    }

    /* STEP 5: If division is being updated, validate it matches timetable's division */
    if (req.body.division !== undefined && timetable.division) {
      const normalizedReqDivision = req.body.division?.trim().toUpperCase() || null;
      if (normalizedReqDivision && normalizedReqDivision !== timetable.division) {
        throw new AppError(
          `Slot division "${normalizedReqDivision}" does not match timetable division "${timetable.division}"`,
          400,
          "DIVISION_MISMATCH",
        );
      }
    }

    const rawWeekStartDate = req.body.weekStartDate;
    const requestedWeek = rawWeekStartDate
      ? normalizeWeekStartDate(rawWeekStartDate)
      : null;
    if (rawWeekStartDate && !requestedWeek) {
      throw new AppError("Invalid weekStartDate", 400, "INVALID_WEEK_START_DATE");
    }

    let targetSlot = slot;
    let targetSlotId = slotId;

    // If HOD is updating a legacy (unscoped) slot while viewing a specific week,
    // materialize ONLY that week first so editing doesn't mutate other weeks.
    if (requestedWeek && slot.weekStartDate !== requestedWeek) {
      const { idMap } = await ensureWeekMaterialized({
        TimetableSlot,
        Timetable,
        timetable,
        weekStartDate: requestedWeek,
        collegeId: req.college_id,
      });
      const mappedId = idMap.get(String(slot._id));
      if (mappedId) {
        const cloned = await TimetableSlot.findOne({
          _id: mappedId,
          college_id: req.college_id,
        });
        if (cloned) {
          targetSlot = cloned;
          targetSlotId = String(cloned._id);
        }
      } else if (!slot.weekStartDate) {
        const existingClone = await TimetableSlot.findOne({
          timetable_id: slot.timetable_id,
          college_id: req.college_id,
          weekStartDate: requestedWeek,
          day: slot.day,
          startTime: slot.startTime,
          endTime: slot.endTime,
        });
        if (existingClone) {
          targetSlot = existingClone;
          targetSlotId = String(existingClone._id);
        }
      }
    }

    const updateData = { ...req.body };
    delete updateData.weekStartDate;
    if (!updateData.division && timetable.division) {
      updateData.division = timetable.division;
    }
    if (updateData.room !== undefined && updateData.room !== null) {
      updateData.room = String(updateData.room).trim().toUpperCase();
    }

    /* ================= SEMESTER VALIDATION ON SUBJECT CHANGE ================= */
    // If the subject is being changed, validate that the new subject's
    // semester matches the timetable's semester.
    if (req.body.subject_id && req.body.subject_id !== targetSlot.subject_id.toString()) {
      const newSubject = await Subject.findOne({
        _id: req.body.subject_id,
        course_id: timetable.course_id,
        college_id: req.college_id,
      });
      if (!newSubject) {
        throw new AppError("Subject does not belong to this course", 404, "SUBJECT_NOT_FOUND");
      }
      if (Number(newSubject.semester) !== Number(timetable.semester)) {
        throw new AppError(
          `Subject "${newSubject.name}" belongs to semester ${newSubject.semester}, but the timetable is for semester ${timetable.semester}. Only subjects from semester ${timetable.semester} can be assigned.`,
          400,
          "SUBJECT_SEMESTER_MISMATCH"
        );
      }
    }

    /* ================= SLOT TYPE VALIDATION ================= */
    // Explicit validation so invalid values return a clear HTTP 400
    // instead of relying on the Mongoose enum ValidationError.
    if (req.body.slotType && !isValidSlotType(req.body.slotType)) {
      throw new AppError("Invalid slot type.", 400, "INVALID_SLOT_TYPE");
    }

    /* STEP 6: If teacher_id is being updated, validate it matches subject's teacher */
    if (req.body.teacher_id) {
      const newTeacher = await Teacher.findOne({ _id: req.body.teacher_id, college_id: req.college_id });
      if (!newTeacher) {
        throw new AppError("New teacher not found", 404, "TEACHER_NOT_FOUND");
      }

      const subject = await Subject.findOne({
        _id: req.body.subject_id || targetSlot.subject_id,
        college_id: req.college_id,
      });
      if (!subject) {
        throw new AppError("Subject not found", 404, "SUBJECT_NOT_FOUND");
      }

      const assignedSubjectTeacherId = subject.teacher_id?._id || subject.teacher_id;
      if (!assignedSubjectTeacherId) {
        throw new AppError(
          `Subject "${subject.name}" does not have an assigned teacher yet. Please assign a teacher to this subject first.`,
          400,
          "SUBJECT_TEACHER_NOT_ASSIGNED",
        );
      }

      if (assignedSubjectTeacherId.toString() !== newTeacher._id.toString()) {
        const assignedTeacher = subject.teacher_id?.name
          ? subject.teacher_id
          : await Teacher.findOne({
              _id: assignedSubjectTeacherId,
              college_id: req.college_id,
            })
              .select("name")
              .lean();
        const assignedTeacherName = assignedTeacher?.name || "another teacher";
        throw new AppError(
          `Cannot change teacher: Subject "${subject.name}" is assigned to ${assignedTeacherName}. Only the subject's assigned teacher can teach this slot.`,
          403,
          "TEACHER_SUBJECT_MISMATCH",
        );
      }

      console.log(`✅ Teacher update validated: ${newTeacher.name} is assigned to ${subject.name}`);
    }

    /* ================= TEACHER DOUBLE BOOKING ON UPDATE ================= */
    // Effective values: use the incoming value if provided, else the slot's
    // current value. Scoped to the target timetable's active academic context
    // (semester + academicYear, DRAFT/PUBLISHED) so ARCHIVED or different-
    // semester/academic-year timetables do not produce false conflicts.
    // Exclude the slot being updated so it never conflicts with itself.
    const effectiveTeacherId = req.body.teacher_id || targetSlot.teacher_id;
    const effectiveDay = req.body.day || targetSlot.day;
    const effectiveStartTime = req.body.startTime || targetSlot.startTime;
    const effectiveEndTime = req.body.endTime || targetSlot.endTime;
    const effectiveWeekStartDate = targetSlot.weekStartDate || requestedWeek || null;

    if (effectiveStartTime >= effectiveEndTime) {
      throw new AppError("Start time must be before end time", 400, "INVALID_TIME");
    }

    const teacherConflict = await findTeacherConflictSlot({
      collegeId: req.college_id,
      teacherId: effectiveTeacherId,
      day: effectiveDay,
      startTime: effectiveStartTime,
      endTime: effectiveEndTime,
      academicYear: timetable.academicYear,
      semester: timetable.semester,
      excludeSlotId: targetSlotId,
      weekStartDate: effectiveWeekStartDate,
    });

    if (teacherConflict) {
      return res.status(409).json({
        message: "Teacher already assigned at this time",
      });
    }

    /* STEP 6: Update slot (NO publish restriction now) */
    const updatedSlot = await TimetableSlot.findOneAndUpdate(
      { _id: targetSlotId, college_id: req.college_id },
      updateData,
      { new: true }
    );

    // Invalidate schedule cache so the next student request rebuilds from MongoDB.
    // Called after DB write succeeds — never before.
    scheduleCache.invalidateTimetable(slot.timetable_id);

    res.json({
      message: "Slot updated successfully",
      slot: updatedSlot,
    });

  } catch (error) {
    if (error instanceof AppError) {
      return res.status(error.statusCode).json({ success: false, message: error.message, code: error.code });
    }
    // Handle Mongoose validation errors (e.g., enum) without leaking internals
    if (error.name === "ValidationError") {
      return res.status(400).json({ success: false, message: "Validation failed. Please check your input." });
    }
    console.error("Update Slot Error:", error);
    res.status(500).json({ success: false, message: "Failed to update slot" });
  }
};

/**
 * DELETE Slot
 */
exports.deleteTimetableSlot = async (req, res) => {
  try {
    const { slotId } = req.params;

    if (!slotId) {
      return res.status(400).json({ message: "Slot ID is required" });
    }

    /* STEP 1: Find slot */
    const slot = await TimetableSlot.findOne({ _id: slotId, college_id: req.college_id });
    if (!slot) {
      return res.status(404).json({ message: "Slot not found" });
    }

    /* STEP 2: Find timetable */
    const timetable = await Timetable.findOne({ _id: slot.timetable_id, college_id: req.college_id });
    if (!timetable) {
      return res.status(404).json({ message: "Timetable not found" });
    }

    assertTimetableMutable(timetable, "slot");

    /* STEP 3: Verify Teacher */
    const teacher = await Teacher.findOne({ user_id: req.user.id, college_id: req.college_id });
    if (!teacher) {
      return res.status(403).json({
        message: "Teacher profile not found",
      });
    }

    /* STEP 4: Verify HOD */
    const department = await Department.findOne({
      _id: timetable.department_id,
      hod_id: teacher._id,
      college_id: req.college_id,
    });

    if (!department) {
      return res.status(403).json({
        message: "Access denied: Only HOD can delete timetable slots",
      });
    }

    const rawWeekStartDate = req.query?.weekStartDate || req.body?.weekStartDate;
    const requestedWeek = rawWeekStartDate
      ? normalizeWeekStartDate(rawWeekStartDate)
      : null;

    let targetSlot = slot;
    if (requestedWeek && slot.weekStartDate !== requestedWeek) {
      const { idMap } = await ensureWeekMaterialized({
        TimetableSlot,
        Timetable,
        timetable,
        weekStartDate: requestedWeek,
        collegeId: req.college_id,
      });
      const mappedId = idMap.get(String(slot._id));
      if (mappedId) {
        const cloned = await TimetableSlot.findOne({
          _id: mappedId,
          college_id: req.college_id,
        });
        if (cloned) targetSlot = cloned;
      } else if (!slot.weekStartDate) {
        const existingClone = await TimetableSlot.findOne({
          timetable_id: slot.timetable_id,
          college_id: req.college_id,
          weekStartDate: requestedWeek,
          day: slot.day,
          startTime: slot.startTime,
          endTime: slot.endTime,
        });
        if (existingClone) targetSlot = existingClone;
      }
    }

    /* STEP 5: Delete slot & deactivate orphaned exceptions */
    // Capture timetable_id before deletion — slot document is gone after deleteOne().
    const timetableIdForCache = targetSlot.timetable_id;
    await targetSlot.deleteOne();

    const slotIdsToDeactivate = [targetSlot._id];
    if (String(slot._id) !== String(targetSlot._id)) {
      slotIdsToDeactivate.push(slot._id);
    }

    await TimetableException.updateMany(
      {
        college_id: req.college_id,
        timetable_id: timetableIdForCache,
        slot_id: { $in: slotIdsToDeactivate },
        isActive: true,
      },
      {
        $set: {
          isActive: false,
          withdrawalReason: "Slot deleted from timetable",
          withdrawnBy: req.user.id,
          withdrawnAt: new Date(),
        },
      },
    );

    // Invalidate schedule cache so the next student request rebuilds from MongoDB.
    // Called after DB write succeeds — never before.
    scheduleCache.invalidateTimetable(timetableIdForCache);

    res.json({
      message: "Timetable slot deleted successfully",
    });

  } catch (error) {
    if (error instanceof AppError) {
      return res.status(error.statusCode).json({ message: error.message, code: error.code });
    }
    console.error("Delete Slot Error:", error);
    res.status(500).json({ message: "Failed to delete timetable slot" });
  }
};