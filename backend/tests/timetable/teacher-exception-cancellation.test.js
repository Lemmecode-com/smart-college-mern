const mongoose = require("mongoose");

jest.mock("../../src/models/timetable.model", () => ({
  find: jest.fn(),
  findOne: jest.fn(),
}));

jest.mock("../../src/models/timetableSlot.model", () => ({
  find: jest.fn(),
  findOne: jest.fn(),
}));

jest.mock("../../src/models/timetableException.model", () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  findById: jest.fn(),
  create: jest.fn(),
  findOneAndUpdate: jest.fn(),
  countDocuments: jest.fn(),
}));

jest.mock("../../src/models/teacher.model", () => ({
  find: jest.fn(),
  findOne: jest.fn(),
}));

jest.mock("../../src/models/user.model", () => ({
  find: jest.fn(),
}));

jest.mock("../../src/models/subject.model", () => ({
  find: jest.fn(),
}));

jest.mock("../../src/models/department.model", () => ({
  findOne: jest.fn(),
}));

jest.mock("../../src/models/notification.model", () => ({
  create: jest.fn().mockResolvedValue({}),
}));

jest.mock("../../src/models/auditLog.model", () => ({
  create: jest.fn().mockResolvedValue({}),
}));

jest.mock("../../src/services/teacher.service", () => ({
  getTeacherWithValidation: jest.fn(),
  getHODStatus: jest.fn().mockResolvedValue({ isHOD: false }),
}));

jest.mock("../../src/services/exceptionValidation.service", () => ({
  checkTeacherConflict: jest.fn().mockResolvedValue(false),
  checkRoomConflict: jest.fn().mockResolvedValue(false),
}));

jest.mock("../../src/services/exceptionReferenceValidation.service", () => ({
  validateExceptionForApproval: jest.fn().mockResolvedValue({}),
  validateExceptionReferences: jest.fn().mockResolvedValue({}),
  assertActiveTeacher: jest.fn(),
  assertSubstituteTeacherCourseMatch: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("../../src/services/scheduleCache.service", () => ({
  cache: {
    invalidateTimetable: jest.fn(),
    get: jest.fn(() => null),
    set: jest.fn(),
    generateKey: jest.fn((...p) => p.join(":")),
  },
}));

const Timetable = require("../../src/models/timetable.model");
const TimetableSlot = require("../../src/models/timetableSlot.model");
const TimetableException = require("../../src/models/timetableException.model");
const Teacher = require("../../src/models/teacher.model");
const User = require("../../src/models/user.model");
const Subject = require("../../src/models/subject.model");
const teacherService = require("../../src/services/teacher.service");
const exceptionValidationService = require("../../src/services/exceptionValidation.service");
const { assertActiveTeacher } = require("../../src/services/exceptionReferenceValidation.service");
const {
  createException,
  createBulkExceptions,
  getMyScheduledSlotsForException,
  assignSubstituteToCancelledException,
  getPendingApprovals,
} = require("../../src/controllers/timetableException.controller");
const {
  getWeeklyTimetableById,
} = require("../../src/controllers/timetable.controller");
const {
  applyExceptionsToSlot,
} = require("../../src/services/timetableSchedule.service");

const mockChain = (resolvedValue) => {
  const chain = {
    populate: jest.fn(() => chain),
    select: jest.fn(() => chain),
    sort: jest.fn(() => chain),
    skip: jest.fn(() => chain),
    limit: jest.fn(() => chain),
    lean: jest.fn().mockResolvedValue(resolvedValue),
    then: (resolve, reject) =>
      Promise.resolve(resolvedValue).then(resolve, reject),
  };
  return chain;
};

const makeRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
};

describe("Teacher Exception Cancellation & HOD Substitute Assignment", () => {
  const collegeId = new mongoose.Types.ObjectId();
  const deptId = new mongoose.Types.ObjectId();
  const ttId = new mongoose.Types.ObjectId();
  const teacherId = new mongoose.Types.ObjectId();
  const otherTeacherId = new mongoose.Types.ObjectId();
  const subTeacherId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const hodUserId = new mongoose.Types.ObjectId();
  const slotId1 = new mongoose.Types.ObjectId();
  const slotId2 = new mongoose.Types.ObjectId();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("getMyScheduledSlotsForException returns only the teacher's slots across requested dates", async () => {
    teacherService.getTeacherWithValidation.mockResolvedValue({
      _id: teacherId,
      department_id: deptId,
      name: "Prof. Deshmukh",
    });

    Timetable.find.mockReturnValue(
      mockChain([
        {
          _id: ttId,
          name: "TY CSE",
          semester: 5,
          academicYear: "2026-2027",
          division: "A",
          workingDays: ["MON", "TUE", "WED", "THU", "FRI"],
        },
      ]),
    );

    // 2026-12-21 is MON, 2026-12-22 is TUE
    TimetableSlot.find.mockReturnValue(
      mockChain([
        {
          _id: slotId1,
          timetable_id: ttId,
          day: "MON",
          startTime: "09:00",
          endTime: "10:00",
          room: "A-101",
          slotType: "LECTURE",
          subject_id: { _id: new mongoose.Types.ObjectId(), name: "DBMS", code: "CS501" },
        },
        {
          _id: slotId2,
          timetable_id: ttId,
          day: "TUE",
          startTime: "11:00",
          endTime: "12:00",
          room: "B-202",
          slotType: "LECTURE",
          subject_id: { _id: new mongoose.Types.ObjectId(), name: "OS", code: "CS502" },
        },
      ]),
    );

    TimetableException.find.mockReturnValue(mockChain([]));

    const req = {
      user: { id: userId, role: "TEACHER" },
      college_id: collegeId,
      query: { startDate: "2026-12-21", endDate: "2026-12-22" },
    };
    const res = makeRes();
    const next = jest.fn();

    await getMyScheduledSlotsForException(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.body.success).toBe(true);
    expect(res.body.data.count).toBe(2);
    expect(res.body.data.slots[0]).toMatchObject({
      date: "2026-12-21",
      day: "MON",
      slot_id: slotId1,
      startTime: "09:00",
    });
    expect(res.body.data.slots[1]).toMatchObject({
      date: "2026-12-22",
      day: "TUE",
      slot_id: slotId2,
      startTime: "11:00",
    });
  });

  it("createException rejects CANCELLED without slot_id and rejects slots not owned by teacher", async () => {
    Timetable.findOne.mockResolvedValue({
      _id: ttId,
      college_id: collegeId,
      department_id: deptId,
      status: "PUBLISHED",
    });
    teacherService.getTeacherWithValidation.mockResolvedValue({
      _id: teacherId,
      department_id: deptId,
    });

    // Missing slot_id -> 400 SLOT_REQUIRED
    const reqMissing = {
      params: { id: ttId },
      user: { id: userId, role: "TEACHER" },
      college_id: collegeId,
      body: {
        exceptionDate: "2026-12-21",
        type: "CANCELLED",
        reason: "Personal leave",
      },
    };
    const nextMissing = jest.fn();
    await createException(reqMissing, makeRes(), nextMissing);
    expect(nextMissing).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 400, code: "SLOT_REQUIRED" }),
    );

    // Unowned slot -> 403 SLOT_NOT_OWNED
    TimetableSlot.findOne.mockResolvedValue({
      _id: slotId1,
      timetable_id: ttId,
      college_id: collegeId,
      teacher_id: otherTeacherId,
    });
    const reqUnowned = {
      params: { id: ttId },
      user: { id: userId, role: "TEACHER" },
      college_id: collegeId,
      body: {
        slot_id: slotId1,
        exceptionDate: "2026-12-21",
        type: "CANCELLED",
        reason: "Personal leave",
      },
    };
    const nextUnowned = jest.fn();
    await createException(reqUnowned, makeRes(), nextUnowned);
    expect(nextUnowned).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 403, code: "SLOT_NOT_OWNED" }),
    );

    // Owned slot -> 201 created without error
    TimetableSlot.findOne.mockResolvedValue({
      _id: slotId1,
      timetable_id: ttId,
      college_id: collegeId,
      teacher_id: teacherId,
    });
    TimetableException.findOne.mockResolvedValue(null);
    TimetableException.create.mockResolvedValue({
      _id: new mongoose.Types.ObjectId(),
      slot_id: slotId1,
      type: "CANCELLED",
      exceptionDate: new Date("2026-12-21"),
    });
    TimetableException.findById.mockReturnValue(
      mockChain({
        _id: new mongoose.Types.ObjectId(),
        slot_id: slotId1,
        type: "CANCELLED",
      }),
    );
    const reqOwned = {
      params: { id: ttId },
      user: { id: userId, role: "TEACHER", email: "t@test.com" },
      college_id: collegeId,
      ip: "127.0.0.1",
      originalUrl: `/api/timetable/${ttId}/exceptions`,
      method: "POST",
      get: jest.fn(() => "jest"),
      body: {
        slot_id: slotId1,
        exceptionDate: "2026-12-21",
        type: "CANCELLED",
        reason: "Personal leave",
      },
    };
    const resOwned = makeRes();
    const nextOwned = jest.fn();
    await createException(reqOwned, resOwned, nextOwned);
    expect(nextOwned).not.toHaveBeenCalled();
    expect(resOwned.statusCode).toBe(201);
  });

  it("createBulkExceptions creates per-slot CANCELLED exceptions with requestGroupId for owned slots", async () => {
    Timetable.findOne.mockResolvedValue({
      _id: ttId,
      college_id: collegeId,
      department_id: deptId,
      status: "PUBLISHED",
    });
    teacherService.getTeacherWithValidation.mockResolvedValue({
      _id: teacherId,
      department_id: deptId,
      name: "Prof. Deshmukh",
    });
    TimetableSlot.findOne.mockImplementation(({ _id }) =>
      Promise.resolve({
        _id,
        timetable_id: ttId,
        college_id: collegeId,
        teacher_id: teacherId,
      }),
    );
    TimetableException.findOne.mockResolvedValue(null);
    TimetableException.create.mockImplementation((doc) =>
      Promise.resolve({ _id: new mongoose.Types.ObjectId(), ...doc }),
    );

    const req = {
      params: { id: ttId },
      user: { id: userId, role: "TEACHER", email: "t@test.com" },
      college_id: collegeId,
      ip: "127.0.0.1",
      originalUrl: `/api/timetable/${ttId}/exceptions/bulk`,
      method: "POST",
      get: jest.fn(() => "jest"),
      body: {
        requestGroupId: "grp-123",
        exceptions: [
          {
            slot_id: slotId1,
            exceptionDate: "2026-12-21",
            type: "CANCELLED",
            reason: "Conference",
          },
          {
            slot_id: slotId2,
            exceptionDate: "2026-12-22",
            type: "CANCELLED",
            reason: "Conference",
          },
        ],
      },
    };
    const res = makeRes();
    const next = jest.fn();

    await createBulkExceptions(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(201);
    expect(res.body.data.successCount).toBe(2);
    expect(TimetableException.create).toHaveBeenCalledTimes(2);
    expect(TimetableException.create).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        slot_id: slotId1,
        type: "CANCELLED",
        requestGroupId: "grp-123",
      }),
    );
  });

  it("applyExceptionsToSlot marks unassigned slot CANCELLED and restores SCHEDULED when reassigned via TEACHER_CHANGE", () => {
    const baseSlot = {
      _id: slotId1,
      teacher_id: { _id: teacherId, name: "Prof. A" },
      room: "A-101",
      toObject() {
        return { ...this };
      },
    };

    const excId = new mongoose.Types.ObjectId();
    const cancelledOnly = applyExceptionsToSlot(
      baseSlot,
      new Date("2026-12-21"),
      [],
      [
        {
          _id: excId,
          type: "CANCELLED",
          reason: "Teacher on leave",
          slot_id: { _id: slotId1 },
          approvedBy: hodUserId,
        },
      ],
    );
    expect(cancelledOnly.status).toBe("CANCELLED");
    expect(cancelledOnly.exception.exceptionId).toEqual(excId);

    const subExcId = new mongoose.Types.ObjectId();
    const reassigned = applyExceptionsToSlot(
      baseSlot,
      new Date("2026-12-21"),
      [],
      [
        {
          _id: excId,
          type: "CANCELLED",
          reason: "Teacher on leave",
          slot_id: { _id: slotId1 },
          reassignedExceptionId: subExcId,
        },
        {
          _id: subExcId,
          type: "TEACHER_CHANGE",
          reason: "Substitute assigned",
          slot_id: { _id: slotId1 },
          substituteTeacher: { _id: subTeacherId, name: "Prof. Sub" },
        },
      ],
    );
    expect(reassigned.status).toBe("SCHEDULED");
    expect(reassigned.exception.type).toBe("TEACHER_CHANGE");
    expect(reassigned.teacher_id.name).toBe("Prof. Sub");
  });

  it("assignSubstituteToCancelledException creates TEACHER_CHANGE, marks CANCELLED COMPLETED, and rejects conflicts", async () => {
    const excId = new mongoose.Types.ObjectId();
    const subExcId = new mongoose.Types.ObjectId();

    TimetableException.findOne.mockImplementation((q) => {
      if (q._id) {
        return Promise.resolve({
          _id: excId,
          college_id: collegeId,
          timetable_id: ttId,
          slot_id: slotId1,
          exceptionDate: new Date("2026-12-21"),
          type: "CANCELLED",
          status: "APPROVED",
          reason: "Leave",
          createdBy: userId,
        });
      }
      return Promise.resolve(null);
    });

    Timetable.findOne.mockResolvedValue({
      _id: ttId,
      college_id: collegeId,
      department_id: deptId,
      academicYear: "2026-2027",
      semester: 5,
      status: "PUBLISHED",
    });

    teacherService.getTeacherWithValidation.mockResolvedValue({
      _id: new mongoose.Types.ObjectId(),
      department_id: deptId,
    });
    teacherService.getHODStatus.mockResolvedValue({ isHOD: true });

    TimetableSlot.findOne.mockResolvedValue({
      _id: slotId1,
      timetable_id: ttId,
      teacher_id: teacherId,
      startTime: "09:00",
      endTime: "10:00",
    });

    assertActiveTeacher.mockResolvedValue({
      _id: subTeacherId,
      name: "Prof. Substitute",
      user_id: new mongoose.Types.ObjectId(),
    });

    // 1. Conflict case -> 409 TEACHER_CONFLICT
    exceptionValidationService.checkTeacherConflict.mockResolvedValueOnce(true);
    const conflictNext = jest.fn();
    await assignSubstituteToCancelledException(
      {
        params: { exceptionId: excId },
        user: { id: hodUserId, role: "HOD" },
        college_id: collegeId,
        body: { substituteTeacher: subTeacherId },
      },
      makeRes(),
      conflictNext,
    );
    expect(conflictNext).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 409, code: "TEACHER_CONFLICT" }),
    );

    // 2. Success case -> creates TEACHER_CHANGE and marks CANCELLED COMPLETED
    exceptionValidationService.checkTeacherConflict.mockResolvedValueOnce(false);
    TimetableException.create.mockResolvedValue({
      _id: subExcId,
      type: "TEACHER_CHANGE",
      status: "APPROVED",
      substituteTeacher: subTeacherId,
    });
    TimetableException.findOneAndUpdate.mockReturnValue(
      mockChain({
        _id: excId,
        status: "COMPLETED",
        reassignedExceptionId: subExcId,
      }),
    );
    TimetableException.findById.mockReturnValue(
      mockChain({
        _id: subExcId,
        type: "TEACHER_CHANGE",
        substituteTeacher: { _id: subTeacherId, name: "Prof. Substitute" },
      }),
    );

    const res = makeRes();
    const next = jest.fn();
    await assignSubstituteToCancelledException(
      {
        params: { exceptionId: excId },
        user: { id: hodUserId, role: "HOD" },
        college_id: collegeId,
        body: { substituteTeacher: subTeacherId, reason: "Cover class" },
      },
      res,
      next,
    );

    expect(next).not.toHaveBeenCalled();
    expect(res.body.success).toBe(true);
    expect(TimetableException.create).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "TEACHER_CHANGE",
        status: "APPROVED",
        substituteTeacher: subTeacherId,
      }),
    );
    expect(TimetableException.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ _id: excId }),
      expect.objectContaining({
        $set: expect.objectContaining({
          status: "COMPLETED",
          reassignedExceptionId: subExcId,
        }),
      }),
      { new: true },
    );
  });

  it("getWeeklyTimetableById attaches current week approved CANCELLED exceptions and exceptionId on initial load", async () => {
    const today = new Date();
    const dayNames = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
    const todayDay = today.getDay();
    const targetDayName = todayDay === 0 ? "MON" : dayNames[todayDay];
    const targetDate = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() + (todayDay === 0 ? 1 : 0),
    );
    const excId = new mongoose.Types.ObjectId();

    Timetable.findOne.mockResolvedValue({
      _id: ttId,
      college_id: collegeId,
      department_id: deptId,
      status: "PUBLISHED",
      name: "TY CSE",
    });

    TimetableSlot.find.mockReturnValue(
      mockChain([
        {
          _id: slotId1,
          day: targetDayName,
          startTime: "09:00",
          endTime: "10:00",
          subject_id: { _id: new mongoose.Types.ObjectId(), name: "DBMS" },
          teacher_id: { _id: teacherId, name: "Prof. A" },
          toObject() {
            return { ...this };
          },
        },
      ]),
    );

    TimetableException.find.mockReturnValue(
      mockChain([
        {
          _id: excId,
          type: "CANCELLED",
          reason: "Workshop",
          exceptionDate: targetDate,
          slot_id: { _id: slotId1, day: targetDayName, startTime: "09:00", endTime: "10:00" },
        },
      ]),
    );

    const res = makeRes();
    await getWeeklyTimetableById(
      {
        params: { timetableId: ttId.toString() },
        query: {},
        user: { id: hodUserId, role: "HOD" },
        college_id: collegeId,
      },
      res,
    );

    expect(res.body.success).toBe(true);
    const daySlots = res.body.data.weekly[targetDayName];
    expect(daySlots).toHaveLength(1);
    expect(daySlots[0].status).toBe("CANCELLED");
    expect(daySlots[0].exception.exceptionId).toEqual(excId);
    expect(daySlots[0].exceptionDate).toBeTruthy();
  });

  it("getPendingApprovals resolves searchTeacher and searchSubject via User, Subject, and TimetableSlot refs", async () => {
    teacherService.getTeacherWithValidation.mockResolvedValue({
      _id: new mongoose.Types.ObjectId(),
      department_id: deptId,
    });
    teacherService.getHODStatus.mockResolvedValue({ isHOD: true });
    Timetable.find.mockReturnValue(mockChain([{ _id: ttId }]));

    const matchedUserId = new mongoose.Types.ObjectId();
    const matchedSubjId = new mongoose.Types.ObjectId();
    User.find.mockReturnValue(mockChain([{ _id: matchedUserId }]));
    Teacher.find.mockReturnValue(mockChain([]));
    Subject.find.mockReturnValue(mockChain([{ _id: matchedSubjId }]));
    TimetableSlot.find.mockReturnValue(mockChain([{ _id: slotId1 }]));

    TimetableException.find.mockReturnValue(mockChain([]));
    TimetableException.countDocuments.mockResolvedValue(0);

    const res = makeRes();
    const next = jest.fn();
    await getPendingApprovals(
      {
        user: { id: hodUserId, role: "HOD" },
        college_id: collegeId,
        query: { searchTeacher: "Deshmukh", searchSubject: "DBMS" },
      },
      res,
      next,
    );

    expect(next).not.toHaveBeenCalled();
    expect(TimetableException.find).toHaveBeenCalledWith(
      expect.objectContaining({
        $and: expect.arrayContaining([
          expect.objectContaining({
            $or: expect.arrayContaining([{ createdBy: { $in: [matchedUserId] } }]),
          }),
          expect.objectContaining({
            $or: expect.arrayContaining([{ slot_id: { $in: [slotId1] } }]),
          }),
        ]),
      }),
    );
  });
});
