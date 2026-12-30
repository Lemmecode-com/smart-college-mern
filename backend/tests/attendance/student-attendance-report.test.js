const mongoose = require("mongoose");

jest.mock("../../src/models/attendanceRecord.model", () => ({
  aggregate: jest.fn(),
}));

jest.mock("../../src/models/attendanceSession.model", () => ({
  find: jest.fn(),
}));

const AttendanceRecord = require("../../src/models/attendanceRecord.model");
const {
  getStudentAttendanceReport,
} = require("../../src/controllers/attendance.controller");

function makeRes() {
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
}

describe("getStudentAttendanceReport — Phase 1 correctness", () => {
  const collegeId = new mongoose.Types.ObjectId();
  const deptId = new mongoose.Types.ObjectId();
  const courseId = new mongoose.Types.ObjectId();
  const studentId = new mongoose.Types.ObjectId();
  const subj1 = new mongoose.Types.ObjectId();
  const sess1 = new mongoose.Types.ObjectId();
  const sess2 = new mongoose.Types.ObjectId();

  const student = {
    _id: studentId,
    college_id: collegeId,
    department_id: deptId,
    course_id: courseId,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("returns 400 INVALID_SUBJECT_ID for a non-ObjectId subjectId", async () => {
    const res = makeRes();
    await getStudentAttendanceReport(
      {
        student,
        college_id: collegeId,
        query: { subjectId: "subject-0" },
      },
      res,
    );

    expect(res.statusCode).toBe(400);
    expect(res.body.code).toBe("INVALID_SUBJECT_ID");
    expect(AttendanceRecord.aggregate).not.toHaveBeenCalled();
  });

  it("returns 400 INVALID_DATE_RANGE when startDate > endDate", async () => {
    const res = makeRes();
    await getStudentAttendanceReport(
      {
        student,
        college_id: collegeId,
        query: { startDate: "2026-12-31", endDate: "2026-12-30" },
      },
      res,
    );

    expect(res.statusCode).toBe(400);
    expect(res.body.code).toBe("INVALID_DATE_RANGE");
    expect(AttendanceRecord.aggregate).not.toHaveBeenCalled();
  });

  it("supports startDate-only and endDate-only using IST day bounds and returns numeric percentage", async () => {
    AttendanceRecord.aggregate
      .mockResolvedValueOnce([
        {
          _id: sess1,
          subjectId: subj1,
          subjectName: "English",
          subjectCode: "ENG101",
          date: new Date("2026-12-30T00:00:00.000Z"),
          lectureNumber: 1,
          startTime: "10:00",
          endTime: "11:00",
          room: "A-1",
          teacher: "Prof. A",
          status: "PRESENT",
        },
        {
          _id: sess2,
          subjectId: subj1,
          subjectName: "English",
          subjectCode: "ENG101",
          date: new Date("2026-12-30T16:00:00.000Z"),
          lectureNumber: 2,
          startTime: "11:00",
          endTime: "12:00",
          room: "A-1",
          teacher: "Prof. A",
          status: "ABSENT",
        },
      ])
      .mockResolvedValueOnce([
        {
          _id: sess1,
          subjectId: subj1,
          subjectName: "English",
          subjectCode: "ENG101",
          date: new Date("2026-12-30T00:00:00.000Z"),
          lectureNumber: 1,
          startTime: "10:00",
          endTime: "11:00",
          room: "A-1",
          teacher: "Prof. A",
          status: "PRESENT",
        },
      ]);

    const res = makeRes();
    await getStudentAttendanceReport(
      {
        student,
        college_id: collegeId,
        query: { endDate: "2026-12-30" },
      },
      res,
    );

    expect(res.statusCode).toBe(200);

    // Verify IST exclusive end bound for 2026-12-30: 2026-12-30T18:30:00.000Z
    const reportPipeline = AttendanceRecord.aggregate.mock.calls[0][0];
    const filterMatch = reportPipeline.find((s) => s.$match && s.$match["session.lectureDate"]);
    expect(filterMatch.$match["session.lectureDate"].$lt).toEqual(
      new Date("2026-12-30T18:30:00.000Z"),
    );

    // Verify numeric percentage & warning flag
    expect(typeof res.body.summary.percentage).toBe("number");
    expect(res.body.summary.percentage).toBe(50);
    expect(typeof res.body.subjectWise[0].percentage).toBe("number");
    expect(res.body.subjectWise[0].percentage).toBe(50);
    expect(res.body.subjectWise[0].warning).toBe(true);

    // Verify today includes sessionId and date
    expect(res.body.today[0].sessionId).toEqual(sess1);
    expect(res.body.today[0].date).toEqual(new Date("2026-12-30T00:00:00.000Z"));
  });
});
