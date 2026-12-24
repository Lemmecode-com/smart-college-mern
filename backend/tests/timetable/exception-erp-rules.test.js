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
}));

jest.mock("../../src/models/teacher.model", () => ({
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
  getHODStatus: jest.fn(),
}));

jest.mock("../../src/services/exceptionValidation.service", () => ({
  checkTeacherConflict: jest.fn().mockResolvedValue(false),
  checkRoomConflict: jest.fn().mockResolvedValue(false),
}));

jest.mock("../../src/services/exceptionReferenceValidation.service", () => ({
  validateExceptionForApproval: jest.fn().mockResolvedValue({}),
  validateExceptionReferences: jest.fn().mockResolvedValue({}),
  assertActiveTeacher: jest.fn(),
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
const Notification = require("../../src/models/notification.model");
const teacherService = require("../../src/services/teacher.service");
const { cache: scheduleCache } = require("../../src/services/scheduleCache.service");
const {
  createException,
  createBulkExceptions,
  createHolidayException,
} = require("../../src/controllers/timetableException.controller");
const {
  applyExceptionsToSlot,
} = require("../../src/services/timetableSchedule.service");

const mockChain = (val) => {
  const chain = {
    populate: jest.fn(() => chain),
    select: jest.fn(() => chain),
    sort: jest.fn(() => chain),
    lean: jest.fn().mockResolvedValue(val),
    then: (resolve, reject) => Promise.resolve(val).then(resolve, reject),
  };
  return chain;
};

const makeRes = () => ({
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
});

describe("ERP Exception Business Logic (Role Scoping, Authority Holidays & Exam/Special Event)", () => {
  const collegeId = new mongoose.Types.ObjectId();
  const deptId = new mongoose.Types.ObjectId();
  const ttId = new mongoose.Types.ObjectId();
  const ttId2 = new mongoose.Types.ObjectId();
  const teacherId = new mongoose.Types.ObjectId();
  const otherTeacherId = new mongoose.Types.ObjectId();
  const subjectId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  const adminUserId = new mongoose.Types.ObjectId();

  beforeEach(() => {
    jest.clearAllMocks();
    Timetable.findOne.mockResolvedValue({
      _id: ttId,
      college_id: collegeId,
      department_id: deptId,
      status: "PUBLISHED",
    });
  });

  it("blocks regular TEACHER from creating HOLIDAY, EXAM, or SPECIAL_EVENT via createException and createBulkExceptions", async () => {
    teacherService.getTeacherWithValidation.mockResolvedValue({
      _id: teacherId,
      department_id: deptId,
    });
    teacherService.getHODStatus.mockResolvedValue({ isHOD: false });

    for (const forbiddenType of ["HOLIDAY", "EXAM", "SPECIAL_EVENT"]) {
      const next = jest.fn();
      await createException(
        {
          params: { id: ttId },
          user: { id: userId, role: "TEACHER" },
          college_id: collegeId,
          body: {
            exceptionDate: "2026-12-25",
            type: forbiddenType,
            reason: "Unauthorized declaration",
          },
        },
        makeRes(),
        next,
      );
      expect(next).toHaveBeenCalledWith(
        expect.objectContaining({
          statusCode: 403,
          code: "AUTHORITY_REQUIRED_FOR_EXCEPTION_TYPE",
        }),
      );
    }

    const resBulk = makeRes();
    const nextBulk = jest.fn();
    await createBulkExceptions(
      {
        params: { id: ttId },
        user: { id: userId, role: "TEACHER" },
        college_id: collegeId,
        body: {
          exceptions: [
            {
              exceptionDate: "2026-12-25",
              type: "HOLIDAY",
              reason: "Attempted holiday",
            },
          ],
        },
      },
      resBulk,
      nextBulk,
    );
    expect(nextBulk).not.toHaveBeenCalled();
    expect(resBulk.body.data.successCount).toBe(0);
    expect(resBulk.body.data.failedCount).toBe(1);
    expect(resBulk.body.data.failures[0].error).toContain("HOD, Principal, or College Admin");
  });

  it("rejects EXTRA exception by regular TEACHER targeting another teacher, and allows self EXTRA as PENDING", async () => {
    teacherService.getTeacherWithValidation.mockResolvedValue({
      _id: teacherId,
      department_id: deptId,
      name: "Prof. Deshmukh",
    });
    teacherService.getHODStatus.mockResolvedValue({ isHOD: false });

    const nextMismatch = jest.fn();
    await createException(
      {
        params: { id: ttId },
        user: { id: userId, role: "TEACHER" },
        college_id: collegeId,
        body: {
          exceptionDate: "2026-12-26",
          type: "EXTRA",
          reason: "Makeup class",
          extraSlot: {
            startTime: "14:00",
            endTime: "15:00",
            subject_id: subjectId,
            teacher_id: otherTeacherId,
          },
        },
      },
      makeRes(),
      nextMismatch,
    );
    expect(nextMismatch).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 403,
        code: "EXTRA_TEACHER_MISMATCH",
      }),
    );

    TimetableException.findOne.mockResolvedValue(null);
    TimetableException.create.mockImplementation((doc) =>
      Promise.resolve({ _id: new mongoose.Types.ObjectId(), ...doc }),
    );
    TimetableException.findById.mockReturnValue(
      mockChain({
        _id: new mongoose.Types.ObjectId(),
        type: "EXTRA",
        status: "PENDING",
      }),
    );

    const resOk = makeRes();
    const nextOk = jest.fn();
    await createException(
      {
        params: { id: ttId },
        user: { id: userId, role: "TEACHER", email: "t@test.com" },
        college_id: collegeId,
        originalUrl: `/api/timetable/${ttId}/exceptions`,
        method: "POST",
        get: jest.fn(() => "jest"),
        body: {
          exceptionDate: "2026-12-26",
          type: "EXTRA",
          reason: "Own makeup lecture",
          extraSlot: {
            startTime: "14:00",
            endTime: "15:00",
            subject_id: subjectId,
          },
        },
      },
      resOk,
      nextOk,
    );

    expect(nextOk).not.toHaveBeenCalled();
    expect(resOk.statusCode).toBe(201);
    expect(TimetableException.create).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "PENDING",
        extraSlot: expect.objectContaining({ teacher_id: teacherId }),
      }),
    );
  });

  it("auto-approves exceptions created directly by HOD (solving self-approval deadlock) without pending HOD alert", async () => {
    teacherService.getTeacherWithValidation.mockResolvedValue({
      _id: teacherId,
      department_id: deptId,
      name: "Dr. HOD",
    });
    teacherService.getHODStatus.mockResolvedValue({ isHOD: true });
    TimetableException.findOne.mockResolvedValue(null);
    TimetableException.create.mockImplementation((doc) =>
      Promise.resolve({ _id: new mongoose.Types.ObjectId(), ...doc }),
    );
    TimetableException.findById.mockReturnValue(
      mockChain({
        _id: new mongoose.Types.ObjectId(),
        type: "HOLIDAY",
        status: "APPROVED",
      }),
    );

    const res = makeRes();
    const next = jest.fn();
    await createException(
      {
        params: { id: ttId },
        user: { id: userId, role: "HOD", email: "hod@test.com" },
        college_id: collegeId,
        originalUrl: `/api/timetable/${ttId}/exceptions`,
        method: "POST",
        get: jest.fn(() => "jest"),
        body: {
          exceptionDate: "2026-12-25",
          type: "HOLIDAY",
          reason: "Christmas",
        },
      },
      res,
      next,
    );

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(201);
    expect(res.body.message).toContain("approved and applied");
    expect(TimetableException.create).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "HOLIDAY",
        status: "APPROVED",
        approvedBy: userId,
        slot_id: null,
      }),
    );
    expect(Notification.create).not.toHaveBeenCalled();
  });

  it("allows COLLEGE_ADMIN / PRINCIPAL to declare college-wide APPROVED HOLIDAY across all published timetables without Teacher profile", async () => {
    Timetable.find.mockReturnValue(
      mockChain([
        { _id: ttId, name: "Sem 1 Div A", department_id: deptId, status: "PUBLISHED" },
        { _id: ttId2, name: "Sem 3 Div B", department_id: deptId, status: "PUBLISHED" },
      ]),
    );
    TimetableException.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ _id: new mongoose.Types.ObjectId() }); // ttId2 already has holiday
    TimetableException.create.mockImplementation((doc) =>
      Promise.resolve({ _id: new mongoose.Types.ObjectId(), ...doc }),
    );

    const res = makeRes();
    const next = jest.fn();
    await createHolidayException(
      {
        user: { id: adminUserId, role: "COLLEGE_ADMIN" },
        college_id: collegeId,
        body: {
          exceptionDate: "2026-12-25",
          reason: "Christmas",
        },
      },
      res,
      next,
    );

    expect(next).not.toHaveBeenCalled();
    expect(teacherService.getTeacherWithValidation).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(201);
    expect(res.body.data.createdCount).toBe(1);
    expect(res.body.data.skippedCount).toBe(1);
    expect(scheduleCache.invalidateTimetable).toHaveBeenCalledWith(ttId.toString());
  });

  it("applyExceptionsToSlot applies EXAM and SPECIAL_EVENT statuses to slots", () => {
    const slotId = new mongoose.Types.ObjectId();
    const baseSlot = {
      _id: slotId,
      day: "FRI",
      startTime: "09:00",
      endTime: "10:00",
      room: "A-1",
      toObject() {
        return { ...this };
      },
    };

    const examResult = applyExceptionsToSlot(
      baseSlot,
      new Date(2026, 11, 25),
      [
        {
          _id: new mongoose.Types.ObjectId(),
          type: "EXAM",
          slot_id: null,
          reason: "End Semester Exam",
        },
      ],
      [],
    );
    expect(examResult.status).toBe("EXAM");
    expect(examResult.exception.type).toBe("EXAM");

    const eventResult = applyExceptionsToSlot(
      baseSlot,
      new Date(2026, 11, 25),
      [],
      [
        {
          _id: new mongoose.Types.ObjectId(),
          type: "SPECIAL_EVENT",
          slot_id: { _id: slotId },
          reason: "Annual Tech Fest",
        },
      ],
    );
    expect(eventResult.status).toBe("SPECIAL_EVENT");
    expect(eventResult.exception.type).toBe("SPECIAL_EVENT");
  });
});
