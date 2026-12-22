const mongoose = require("mongoose");

jest.mock("../../src/models/timetable.model", () => ({
  findOne: jest.fn(),
}));

jest.mock("../../src/models/timetableSlot.model", () => ({
  find: jest.fn(),
}));

jest.mock("../../src/models/timetableException.model", () => ({
  find: jest.fn(),
}));

jest.mock("../../src/services/scheduleCache.service", () => ({
  cache: {
    generateKey: jest.fn((...parts) => parts.join(":")),
    get: jest.fn(() => null),
    set: jest.fn(),
    invalidateTimetable: jest.fn(),
  },
}));

jest.mock("../../src/models/teacher.model", () => ({
  find: jest.fn(),
  findOne: jest.fn(),
}));

jest.mock("../../src/models/subject.model", () => ({
  find: jest.fn(),
}));

jest.mock("../../src/models/department.model", () => ({}));

jest.mock("../../src/services/hodDashboard.service", () => ({
  getHodDashboardData: jest.fn(),
}));

jest.mock("../../src/services/teacherSubjectAssignment.service", () => ({
  assignSubjectToTeacher: jest.fn(),
  unassignSubjectFromTeacher: jest.fn(),
  getTeacherSubjects: jest.fn(),
}));

const Timetable = require("../../src/models/timetable.model");
const TimetableSlot = require("../../src/models/timetableSlot.model");
const TimetableException = require("../../src/models/timetableException.model");
const Teacher = require("../../src/models/teacher.model");
const Subject = require("../../src/models/subject.model");
const teacherSubjectAssignmentService = require("../../src/services/teacherSubjectAssignment.service");
const { generateSchedule } = require("../../src/services/timetableSchedule.service");
const {
  getHodTeachers,
  getHodSubjects,
  assignHodTeacherSubjects,
} = require("../../src/controllers/hod.controller");

const mockChain = (resolvedValue) => {
  const chain = {
    populate: jest.fn(() => chain),
    select: jest.fn(() => chain),
    sort: jest.fn(() => chain),
    lean: jest.fn().mockResolvedValue(resolvedValue),
    then: (resolve, reject) => Promise.resolve(resolvedValue).then(resolve, reject),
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

describe("MyTimetable schedule period boundary", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("emits regular weekly slots inside timetable dates and omits regular slots after timetable.endDate", async () => {
    const collegeId = new mongoose.Types.ObjectId();
    const ttId = new mongoose.Types.ObjectId();
    const slotId = new mongoose.Types.ObjectId();
    const teacherId = new mongoose.Types.ObjectId();

    const timetableDoc = {
      _id: ttId,
      college_id: collegeId,
      name: "BSc Sem 1",
      semester: 1,
      academicYear: "2026-2027",
      status: "PUBLISHED",
      workingDays: ["MON", "TUE", "WED", "THU", "FRI", "SAT"],
      startDate: new Date("2026-12-21T00:00:00.000Z"),
      endDate: new Date("2026-12-26T00:00:00.000Z"),
      department_id: { _id: new mongoose.Types.ObjectId(), name: "Science" },
      course_id: { _id: new mongoose.Types.ObjectId(), name: "BSc", code: "BSC" },
    };

    const monSlot = {
      _id: slotId,
      day: "MON",
      startTime: "09:00",
      endTime: "10:00",
      subject_id: { _id: new mongoose.Types.ObjectId(), name: "Botany 1", code: "SCI-101" },
      teacher_id: { _id: teacherId, name: "Ayush Sharma", email: "ayush@test.com" },
      room: "B204",
      slotType: "LECTURE",
      toObject() {
        return {
          _id: this._id,
          day: this.day,
          startTime: this.startTime,
          endTime: this.endTime,
          subject_id: this.subject_id,
          teacher_id: this.teacher_id,
          room: this.room,
          slotType: this.slotType,
        };
      },
    };

    Timetable.findOne.mockReturnValue(mockChain(timetableDoc));
    TimetableSlot.find.mockReturnValue(mockChain([monSlot]));
    TimetableException.find.mockReturnValue(mockChain([]));

    // Query spans two Mondays: Dec 21 (inside endDate Dec 26) and Dec 28 (after endDate Dec 26)
    const result = await generateSchedule(
      ttId.toString(),
      new Date(2026, 11, 21),
      new Date(2026, 11, 28),
      {},
      collegeId.toString(),
    );

    const dec21 = result.schedule.find((d) => d.date === "2026-12-21");
    const dec28 = result.schedule.find((d) => d.date === "2026-12-28");

    expect(dec21.slots).toHaveLength(1);
    expect(dec21.slots[0].subject_id.name).toBe("Botany 1");
    expect(dec28).toBeUndefined();
  });
});

describe("HOD Teachers details and subject assignment endpoints", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("getHodTeachers returns full non-sensitive profile details alongside assignedSubjects", async () => {
    const collegeId = new mongoose.Types.ObjectId();
    const deptId = new mongoose.Types.ObjectId();
    const teacherId = new mongoose.Types.ObjectId();
    const courseId = new mongoose.Types.ObjectId();
    const subjectId = new mongoose.Types.ObjectId();

    Teacher.find.mockReturnValue(
      mockChain([
        {
          _id: teacherId,
          employeeId: "EMP-101",
          name: "Dr. Meera Kulkarni",
          email: "meera@college.edu",
          mobileNumber: "9876543210",
          designation: "Associate Professor",
          qualification: "Ph.D.",
          experienceYears: 9,
          employmentType: "FULL_TIME",
          joiningDate: new Date("2021-06-15"),
          specialization: "Organic Chemistry",
          status: "ACTIVE",
          courses: [{ _id: courseId, name: "MSc Chemistry", code: "MSC-CHEM" }],
        },
      ]),
    );

    Subject.find.mockReturnValue(
      mockChain([
        {
          _id: subjectId,
          name: "Advanced Organic Chemistry",
          code: "CH-301",
          semester: 3,
          credits: 4,
          subjectType: "THEORY",
          course_id: { _id: courseId, name: "MSc Chemistry", code: "MSC-CHEM" },
          teacher_id: teacherId,
        },
      ]),
    );

    const req = {
      department: { _id: deptId, name: "Science" },
      college_id: collegeId,
      user: { college_id: collegeId },
    };
    const res = makeRes();

    await getHodTeachers(req, res);

    expect(res.body.success).toBe(true);
    expect(res.body.data.teachers).toHaveLength(1);
    expect(res.body.data.teachers[0].mobileNumber).toBe("9876543210");
    expect(res.body.data.teachers[0].assignedSubjects).toHaveLength(1);
    expect(res.body.data.teachers[0].assignedSubjects[0].code).toBe("CH-301");
  });

  it("getHodSubjects returns active subjects in HOD department", async () => {
    const collegeId = new mongoose.Types.ObjectId();
    const deptId = new mongoose.Types.ObjectId();

    Subject.find.mockReturnValue(
      mockChain([
        {
          _id: new mongoose.Types.ObjectId(),
          name: "Linear Algebra",
          code: "MA-102",
          semester: 1,
        },
      ]),
    );

    const req = {
      department: { _id: deptId },
      college_id: collegeId,
      user: { college_id: collegeId },
    };
    const res = makeRes();

    await getHodSubjects(req, res);

    expect(res.body.success).toBe(true);
    expect(res.body.data.subjects).toHaveLength(1);
    expect(res.body.data.subjects[0].name).toBe("Linear Algebra");
  });

  it("assignHodTeacherSubjects unassigns removed subjects and assigns selected subjects", async () => {
    const collegeId = new mongoose.Types.ObjectId();
    const deptId = new mongoose.Types.ObjectId();
    const teacherId = new mongoose.Types.ObjectId();
    const oldSubjId = new mongoose.Types.ObjectId();
    const newSubjId = new mongoose.Types.ObjectId();

    Teacher.findOne.mockResolvedValue({
      _id: teacherId,
      department_id: deptId,
      college_id: collegeId,
    });

    // First Subject.find: verify requested active dept subjects
    // Second Subject.find: find currently assigned subjects for this teacher
    Subject.find
      .mockReturnValueOnce(mockChain([{ _id: newSubjId }]))
      .mockReturnValueOnce(mockChain([{ _id: oldSubjId }]));

    teacherSubjectAssignmentService.unassignSubjectFromTeacher.mockResolvedValue({
      success: true,
    });
    teacherSubjectAssignmentService.assignSubjectToTeacher.mockResolvedValue({
      success: true,
    });
    teacherSubjectAssignmentService.getTeacherSubjects.mockResolvedValue({
      subjects: [{ _id: newSubjId, name: "Botany 2", code: "BOT-102" }],
    });

    const req = {
      department: { _id: deptId },
      user: { college_id: collegeId },
      params: { teacherId: teacherId.toString() },
      body: { subjectIds: [newSubjId.toString()] },
    };
    const res = makeRes();

    await assignHodTeacherSubjects(req, res);

    expect(teacherSubjectAssignmentService.unassignSubjectFromTeacher).toHaveBeenCalledWith(
      teacherId,
      oldSubjId.toString(),
      collegeId,
    );
    expect(teacherSubjectAssignmentService.assignSubjectToTeacher).toHaveBeenCalledWith(
      teacherId,
      newSubjId.toString(),
      collegeId,
    );
    expect(res.body.data.unassignedCount).toBe(1);
    expect(res.body.data.assignedSubjects).toHaveLength(1);
  });
});
