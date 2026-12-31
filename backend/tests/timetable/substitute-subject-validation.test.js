const mongoose = require("mongoose");

jest.mock("../../src/models/teacher.model", () => ({
  findOne: jest.fn(),
}));

jest.mock("../../src/models/subject.model", () => ({
  findOne: jest.fn(),
}));

jest.mock("../../src/models/timetableSlot.model", () => ({
  findOne: jest.fn(),
}));

jest.mock("../../src/models/timetable.model", () => ({
  findOne: jest.fn(),
}));

jest.mock("../../src/models/timetableException.model", () => ({
  findOne: jest.fn(),
}));

const Teacher = require("../../src/models/teacher.model");
const Subject = require("../../src/models/subject.model");
const TimetableSlot = require("../../src/models/timetableSlot.model");
const Timetable = require("../../src/models/timetable.model");
const TimetableException = require("../../src/models/timetableException.model");
const {
  validateExceptionReferences,
  validateExceptionForApproval,
  assertSubstituteTeacherCourseMatch,
} = require("../../src/services/exceptionReferenceValidation.service");

function makeLeanChain(value) {
  return {
    select: jest.fn().mockReturnValue({
      lean: jest.fn().mockResolvedValue(value),
    }),
  };
}

describe("Substitute Teacher Course Validation", () => {
  const collegeId = new mongoose.Types.ObjectId();
  const deptId = new mongoose.Types.ObjectId();
  const ttId = new mongoose.Types.ObjectId();
  const slotId = new mongoose.Types.ObjectId();
  const bscCourseId = new mongoose.Types.ObjectId();
  const baCourseId = new mongoose.Types.ObjectId();
  const botanySubjId = new mongoose.Types.ObjectId();
  const ayushId = new mongoose.Types.ObjectId();
  const nimitaId = new mongoose.Types.ObjectId();
  const otherCourseTeacherId = new mongoose.Types.ObjectId();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("allows any teacher assigned to the same course (e.g. Nimita in B.Sc) as substitute", async () => {
    Subject.findOne.mockImplementation((q) => {
      if (q && q._id) {
        return makeLeanChain({
          _id: botanySubjId,
          name: "Botany 1",
          course_id: bscCourseId,
        });
      }
      return makeLeanChain(null);
    });

    await expect(
      assertSubstituteTeacherCourseMatch(
        { _id: slotId, subject_id: botanySubjId },
        { _id: nimitaId, name: "Nimita Agrawal", courses: [bscCourseId] },
        collegeId,
      ),
    ).resolves.toBeUndefined();
  });

  it("rejects a teacher not assigned to the slot's course", async () => {
    Subject.findOne.mockImplementation((q) => {
      if (q && q._id) {
        return makeLeanChain({
          _id: botanySubjId,
          name: "Botany 1",
          course_id: bscCourseId,
        });
      }
      return makeLeanChain(null);
    });

    await expect(
      assertSubstituteTeacherCourseMatch(
        { _id: slotId, subject_id: botanySubjId },
        {
          _id: otherCourseTeacherId,
          name: "Prof. Other Course",
          courses: [baCourseId],
        },
        collegeId,
      ),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "TEACHER_COURSE_MISMATCH",
    });
  });

  it("enforces course match during validateExceptionReferences for TEACHER_CHANGE", async () => {
    TimetableSlot.findOne.mockResolvedValue({
      _id: slotId,
      timetable_id: ttId,
      college_id: collegeId,
      subject_id: botanySubjId,
      teacher_id: ayushId,
    });
    Timetable.findOne.mockReturnValue(
      makeLeanChain({ _id: ttId, course_id: bscCourseId }),
    );
    Teacher.findOne.mockResolvedValue({
      _id: otherCourseTeacherId,
      name: "Prof. Other Course",
      college_id: collegeId,
      department_id: deptId,
      status: "ACTIVE",
      courses: [baCourseId],
    });
    Subject.findOne.mockImplementation((q) => {
      if (q && q._id) {
        return makeLeanChain({
          _id: botanySubjId,
          name: "Botany 1",
          course_id: bscCourseId,
        });
      }
      return makeLeanChain(null);
    });

    await expect(
      validateExceptionReferences({
        type: "TEACHER_CHANGE",
        substituteTeacher: otherCourseTeacherId,
        collegeId,
        departmentId: deptId,
        timetableId: ttId,
        slotId,
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: "TEACHER_COURSE_MISMATCH",
    });
  });

  it("does not allow exception approval to bypass course validation", async () => {
    const excId = new mongoose.Types.ObjectId();
    TimetableException.findOne.mockResolvedValue({
      _id: excId,
      college_id: collegeId,
      timetable_id: ttId,
      slot_id: slotId,
      type: "TEACHER_CHANGE",
      substituteTeacher: otherCourseTeacherId,
    });
    Timetable.findOne.mockResolvedValue({
      _id: ttId,
      college_id: collegeId,
      department_id: deptId,
      course_id: bscCourseId,
      status: "PUBLISHED",
    });
    TimetableSlot.findOne.mockResolvedValue({
      _id: slotId,
      timetable_id: ttId,
      college_id: collegeId,
      subject_id: botanySubjId,
      teacher_id: ayushId,
    });
    Teacher.findOne.mockResolvedValue({
      _id: otherCourseTeacherId,
      name: "Prof. Other Course",
      college_id: collegeId,
      department_id: deptId,
      status: "ACTIVE",
      courses: [baCourseId],
    });
    Subject.findOne.mockImplementation((q) => {
      if (q && q._id) {
        return makeLeanChain({
          _id: botanySubjId,
          name: "Botany 1",
          course_id: bscCourseId,
        });
      }
      return makeLeanChain(null);
    });

    await expect(validateExceptionForApproval(excId, collegeId)).rejects.toMatchObject({
      statusCode: 409,
      code: "TEACHER_COURSE_MISMATCH",
    });
  });
});
