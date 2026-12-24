const request = require("supertest");
const mongoose = require("mongoose");
const { MongoMemoryReplSet } = require("mongodb-memory-server");
const app = require("../../app");
const {
  createCollege,
  createUser,
  createTeacher,
  createStudent,
  createDepartment,
  createCourse,
  createSubject,
} = require("../helpers/factories");
const { loginAsTeacher } = require("../helpers/testAuth");
const Timetable = require("../../src/models/timetable.model");
const TimetableSlot = require("../../src/models/timetableSlot.model");
const TimetableException = require("../../src/models/timetableException.model");
const AttendanceSession = require("../../src/models/attendanceSession.model");
const AttendanceRecord = require("../../src/models/attendanceRecord.model");
const { getISTDayBounds } = require("../../src/utils/date.utils");

describe("Attendance Holiday Blocking (IST Full-day & Single-slot)", () => {
  let replSet;

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(replSet.getUri());
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (replSet) {
      await replSet.stop();
    }
  });

  beforeEach(async () => {
    const collections = mongoose.connection.collections;
    for (const key in collections) {
      await collections[key].deleteMany({});
    }
  });

  const setupAcademicContext = async (tag = "hol") => {
    const uid = `${tag}-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
    const todayBounds = getISTDayBounds(new Date());

    const college = await createCollege({
      code: `COL-${uid}`,
      name: `Holiday Test College ${tag}`,
      email: `college.${uid}@test.com`,
    });

    const teacherUser = await createUser({
      email: `teacher.${uid}@test.com`,
      password: "Test@Password123",
      role: "TEACHER",
      college_id: college._id,
    });

    const department = await createDepartment({
      college_id: college._id,
      createdBy: teacherUser._id,
    });

    const teacher = await createTeacher({
      user_id: teacherUser._id,
      college_id: college._id,
      department_id: department._id,
      email: teacherUser.email,
      createdBy: teacherUser._id,
    });

    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      code: `CRS-${uid}`,
    });

    const subject = await createSubject({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      teacher_id: teacher._id,
      code: `SUB-${uid}`,
      name: "Computer Networks",
    });

    const student = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      email: `student.${uid}@test.com`,
      fullName: "Test Student",
      status: "APPROVED",
    });

    const timetable = await Timetable.create({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      semester: 1,
      academicYear: "2026-2027",
      name: `TT ${uid}`,
      status: "PUBLISHED",
      createdBy: teacher._id,
      workingDays: ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"],
      startDate: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
      endDate: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    });

    const slot1 = await TimetableSlot.create({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      timetable_id: timetable._id,
      day: todayBounds.dayName,
      startTime: "09:00",
      endTime: "10:00",
      subject_id: subject._id,
      teacher_id: teacher._id,
      room: "A-101",
      slotType: "LECTURE",
    });

    const slot2 = await TimetableSlot.create({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      timetable_id: timetable._id,
      day: todayBounds.dayName,
      startTime: "10:00",
      endTime: "11:00",
      subject_id: subject._id,
      teacher_id: teacher._id,
      room: "A-102",
      slotType: "LECTURE",
    });

    const { agent } = await loginAsTeacher(
      app,
      teacherUser.email,
      "Test@Password123",
    );

    return {
      todayBounds,
      college,
      teacherUser,
      teacher,
      department,
      course,
      subject,
      student,
      timetable,
      slot1,
      slot2,
      agent,
    };
  };

  const getErrorMessage = (res) => res.body.message || res.body.error?.message || "";
  const getErrorCode = (res) => res.body.code || res.body.error?.code;

  it("blocks all slots across today-slots, session creation, marking, and editing on a full-day holiday (without altering existing records)", async () => {
    const ctx = await setupAcademicContext("fullday");

    // Pre-existing OPEN sessions created before the holiday exception (must NOT be modified/deleted)
    const sessionForMark = await AttendanceSession.create({
      college_id: ctx.college._id,
      department_id: ctx.department._id,
      course_id: ctx.course._id,
      subject_id: ctx.subject._id,
      teacher_id: ctx.teacher._id,
      slot_id: ctx.slot1._id,
      lectureDate: new Date(ctx.todayBounds.start.getTime() + 9 * 60 * 60 * 1000),
      lectureNumber: 101,
      totalStudents: 1,
      status: "OPEN",
      slotSnapshot: {
        subject_id: ctx.subject._id,
        subject_name: ctx.subject.name,
        subject_code: ctx.subject.code,
        teacher_id: ctx.teacher._id,
        teacher_name: ctx.teacher.name,
        day: ctx.slot1.day,
        startTime: ctx.slot1.startTime,
        endTime: ctx.slot1.endTime,
        slotType: "LECTURE",
      },
    });

    const sessionForEdit = await AttendanceSession.create({
      college_id: ctx.college._id,
      department_id: ctx.department._id,
      course_id: ctx.course._id,
      subject_id: ctx.subject._id,
      teacher_id: ctx.teacher._id,
      slot_id: ctx.slot2._id,
      lectureDate: new Date(ctx.todayBounds.start.getTime() + 10 * 60 * 60 * 1000),
      lectureNumber: 102,
      totalStudents: 1,
      presentCount: 1,
      absentCount: 0,
      status: "OPEN",
      slotSnapshot: {
        subject_id: ctx.subject._id,
        subject_name: ctx.subject.name,
        subject_code: ctx.subject.code,
        teacher_id: ctx.teacher._id,
        teacher_name: ctx.teacher.name,
        day: ctx.slot2.day,
        startTime: ctx.slot2.startTime,
        endTime: ctx.slot2.endTime,
        slotType: "LECTURE",
      },
    });

    await AttendanceRecord.create({
      college_id: ctx.college._id,
      session_id: sessionForEdit._id,
      student_id: ctx.student._id,
      status: "PRESENT",
      markedBy: ctx.teacher._id,
    });

    // Full-day holiday (no slot_id, approved, active) stored at IST midnight (start bound)
    await TimetableException.create({
      college_id: ctx.college._id,
      timetable_id: ctx.timetable._id,
      slot_id: null,
      exceptionDate: ctx.todayBounds.start,
      type: "HOLIDAY",
      status: "APPROVED",
      approvedBy: ctx.teacherUser._id,
      isActive: true,
      reason: "Christmas Holiday",
      createdBy: ctx.teacherUser._id,
    });

    // 1. today-slots reports 0 available and marks both slots as blocked on holiday
    const todaySlotsRes = await ctx.agent
      .get("/api/attendance/today-slots")
      .expect(200);
    expect(todaySlotsRes.body.availableForAttendance).toBe(0);
    expect(todaySlotsRes.body.slots).toHaveLength(2);
    todaySlotsRes.body.slots.forEach((s) => {
      expect(s.canStartAttendance).toBe(false);
      expect(s.isHoliday).toBe(true);
      expect(s.message).toContain("full-day holiday");
      expect(s.message).toContain("Christmas Holiday");
    });

    // 2. Session creation blocked for both slots
    for (const [idx, slot] of [ctx.slot1, ctx.slot2].entries()) {
      const createRes = await ctx.agent
        .post("/api/attendance/sessions")
        .send({
          slot_id: slot._id.toString(),
          lectureDate: ctx.todayBounds.istDateStr,
          lectureNumber: idx + 1,
        })
        .expect(400);
      expect(getErrorCode(createRes)).toBe("ATTENDANCE_BLOCKED_HOLIDAY");
      expect(getErrorMessage(createRes)).toContain("Christmas Holiday");
    }

    // 3. Marking blocked on existing OPEN session without mutating it
    const markRes = await ctx.agent
      .post(`/api/attendance/sessions/${sessionForMark._id}/mark`)
      .send({
        attendance: [{ student_id: ctx.student._id.toString(), status: "PRESENT" }],
      })
      .expect(400);
    expect(getErrorCode(markRes)).toBe("ATTENDANCE_BLOCKED_HOLIDAY");
    expect(getErrorMessage(markRes)).toContain("Christmas Holiday");
    expect(await AttendanceRecord.countDocuments({ session_id: sessionForMark._id })).toBe(0);

    // 4. Editing blocked on existing OPEN session without changing existing record
    const editRes = await ctx.agent
      .put(`/api/attendance/sessions/${sessionForEdit._id}/edit`)
      .send({
        attendance: [{ student_id: ctx.student._id.toString(), status: "ABSENT" }],
      })
      .expect(400);
    expect(getErrorCode(editRes)).toBe("ATTENDANCE_BLOCKED_HOLIDAY");
    expect(getErrorMessage(editRes)).toContain("Christmas Holiday");

    const preservedRecord = await AttendanceRecord.findOne({
      session_id: sessionForEdit._id,
      student_id: ctx.student._id,
    });
    expect(preservedRecord.status).toBe("PRESENT");
  });

  it("blocks marking and editing on explicit 2026-12-25 IST holiday boundary", async () => {
    const ctx = await setupAcademicContext("dec25");
    const dec25StartIst = new Date("2026-12-24T18:30:00.000Z"); // 2026-12-25 00:00:00 IST
    const dec25ClassTimeIst = new Date("2026-12-25T09:00:00+05:30");

    const dec25Session = await AttendanceSession.create({
      college_id: ctx.college._id,
      department_id: ctx.department._id,
      course_id: ctx.course._id,
      subject_id: ctx.subject._id,
      teacher_id: ctx.teacher._id,
      slot_id: ctx.slot1._id,
      lectureDate: dec25ClassTimeIst,
      lectureNumber: 201,
      totalStudents: 1,
      status: "OPEN",
      slotSnapshot: {
        subject_id: ctx.subject._id,
        subject_name: ctx.subject.name,
        subject_code: ctx.subject.code,
        teacher_id: ctx.teacher._id,
        teacher_name: ctx.teacher.name,
        day: "FRI",
        startTime: "09:00",
        endTime: "10:00",
        slotType: "LECTURE",
      },
    });

    await TimetableException.create({
      college_id: ctx.college._id,
      timetable_id: ctx.timetable._id,
      slot_id: null,
      exceptionDate: dec25StartIst,
      type: "HOLIDAY",
      status: "APPROVED",
      approvedBy: ctx.teacherUser._id,
      isActive: true,
      reason: "Chrismas",
      createdBy: ctx.teacherUser._id,
    });

    const markRes = await ctx.agent
      .post(`/api/attendance/sessions/${dec25Session._id}/mark`)
      .send({
        attendance: [{ student_id: ctx.student._id.toString(), status: "PRESENT" }],
      })
      .expect(400);
    expect(getErrorCode(markRes)).toBe("ATTENDANCE_BLOCKED_HOLIDAY");
    expect(getErrorMessage(markRes)).toContain("2026-12-25");
    expect(getErrorMessage(markRes)).toContain("Chrismas");

    const editRes = await ctx.agent
      .put(`/api/attendance/sessions/${dec25Session._id}/edit`)
      .send({
        attendance: [{ student_id: ctx.student._id.toString(), status: "ABSENT" }],
      })
      .expect(400);
    expect(getErrorCode(editRes)).toBe("ATTENDANCE_BLOCKED_HOLIDAY");
    expect(getErrorMessage(editRes)).toContain("2026-12-25");
  });

  it("blocks only the targeted slot on a single-slot holiday while allowing other slots on the same day", async () => {
    const ctx = await setupAcademicContext("singleslot");

    const preExistingBlockedSession = await AttendanceSession.create({
      college_id: ctx.college._id,
      department_id: ctx.department._id,
      course_id: ctx.course._id,
      subject_id: ctx.subject._id,
      teacher_id: ctx.teacher._id,
      slot_id: ctx.slot1._id,
      lectureDate: new Date(ctx.todayBounds.start.getTime() + 9 * 60 * 60 * 1000),
      lectureNumber: 301,
      totalStudents: 1,
      status: "OPEN",
      slotSnapshot: {
        subject_id: ctx.subject._id,
        subject_name: ctx.subject.name,
        subject_code: ctx.subject.code,
        teacher_id: ctx.teacher._id,
        teacher_name: ctx.teacher.name,
        day: ctx.slot1.day,
        startTime: ctx.slot1.startTime,
        endTime: ctx.slot1.endTime,
        slotType: "LECTURE",
      },
    });

    // Single-slot holiday on slot1 only
    await TimetableException.create({
      college_id: ctx.college._id,
      timetable_id: ctx.timetable._id,
      slot_id: ctx.slot1._id,
      exceptionDate: ctx.todayBounds.start,
      type: "HOLIDAY",
      status: "APPROVED",
      approvedBy: ctx.teacherUser._id,
      isActive: true,
      reason: "Morning Convocation",
      createdBy: ctx.teacherUser._id,
    });

    // 1. today-slots blocks slot1 only; slot2 remains available
    const todaySlotsRes = await ctx.agent
      .get("/api/attendance/today-slots")
      .expect(200);
    expect(todaySlotsRes.body.availableForAttendance).toBe(1);
    const s1View = todaySlotsRes.body.slots.find(
      (s) => s._id === ctx.slot1._id.toString(),
    );
    const s2View = todaySlotsRes.body.slots.find(
      (s) => s._id === ctx.slot2._id.toString(),
    );
    expect(s1View.canStartAttendance).toBe(false);
    expect(s1View.isHoliday).toBe(true);
    expect(s1View.message).toContain("this slot is marked as a holiday");
    expect(s2View.canStartAttendance).toBe(true);
    expect(s2View.isHoliday).toBe(false);

    // 2. Session creation, marking, and editing blocked for slot1
    const createSlot1Res = await ctx.agent
      .post("/api/attendance/sessions")
      .send({
        slot_id: ctx.slot1._id.toString(),
        lectureDate: ctx.todayBounds.istDateStr,
        lectureNumber: 1,
      })
      .expect(400);
    expect(getErrorCode(createSlot1Res)).toBe("ATTENDANCE_BLOCKED_HOLIDAY");

    const markSlot1Res = await ctx.agent
      .post(`/api/attendance/sessions/${preExistingBlockedSession._id}/mark`)
      .send({
        attendance: [{ student_id: ctx.student._id.toString(), status: "PRESENT" }],
      })
      .expect(400);
    expect(getErrorCode(markSlot1Res)).toBe("ATTENDANCE_BLOCKED_HOLIDAY");

    const editSlot1Res = await ctx.agent
      .put(`/api/attendance/sessions/${preExistingBlockedSession._id}/edit`)
      .send({
        attendance: [{ student_id: ctx.student._id.toString(), status: "ABSENT" }],
      })
      .expect(400);
    expect(getErrorCode(editSlot1Res)).toBe("ATTENDANCE_BLOCKED_HOLIDAY");

    // 3. Slot2 can still create, mark, and edit normally on the same day
    const createSlot2Res = await ctx.agent
      .post("/api/attendance/sessions")
      .send({
        slot_id: ctx.slot2._id.toString(),
        lectureDate: ctx.todayBounds.istDateStr,
        lectureNumber: 1,
      })
      .expect(201);
    const slot2SessionId = createSlot2Res.body.data.session._id;

    await ctx.agent
      .post(`/api/attendance/sessions/${slot2SessionId}/mark`)
      .send({
        attendance: [{ student_id: ctx.student._id.toString(), status: "PRESENT" }],
      })
      .expect(200);

    await ctx.agent
      .put(`/api/attendance/sessions/${slot2SessionId}/edit`)
      .send({
        attendance: [{ student_id: ctx.student._id.toString(), status: "ABSENT" }],
      })
      .expect(200);

    const updatedRecord = await AttendanceRecord.findOne({
      session_id: slot2SessionId,
      student_id: ctx.student._id,
    });
    expect(updatedRecord.status).toBe("ABSENT");
  });

  it("allows today-slots, session creation, marking, and editing on a normal day (and ignores PENDING / inactive holidays)", async () => {
    const ctx = await setupAcademicContext("normal");

    // Non-blocking holiday exceptions (PENDING and isActive: false)
    await TimetableException.create({
      college_id: ctx.college._id,
      timetable_id: ctx.timetable._id,
      slot_id: null,
      exceptionDate: ctx.todayBounds.start,
      type: "HOLIDAY",
      status: "PENDING",
      isActive: true,
      reason: "Unapproved Holiday",
      createdBy: ctx.teacherUser._id,
    });

    await TimetableException.create({
      college_id: ctx.college._id,
      timetable_id: ctx.timetable._id,
      slot_id: ctx.slot1._id,
      exceptionDate: ctx.todayBounds.start,
      type: "HOLIDAY",
      status: "APPROVED",
      approvedBy: ctx.teacherUser._id,
      isActive: false,
      reason: "Deactivated Holiday",
      createdBy: ctx.teacherUser._id,
    });

    const todaySlotsRes = await ctx.agent
      .get("/api/attendance/today-slots")
      .expect(200);
    expect(todaySlotsRes.body.availableForAttendance).toBe(2);
    todaySlotsRes.body.slots.forEach((s) => {
      expect(s.canStartAttendance).toBe(true);
      expect(s.isHoliday).toBe(false);
    });

    const createRes = await ctx.agent
      .post("/api/attendance/sessions")
      .send({
        slot_id: ctx.slot1._id.toString(),
        lectureDate: ctx.todayBounds.istDateStr,
        lectureNumber: 1,
      })
      .expect(201);
    const sessionId = createRes.body.data.session._id;

    await ctx.agent
      .post(`/api/attendance/sessions/${sessionId}/mark`)
      .send({
        attendance: [{ student_id: ctx.student._id.toString(), status: "PRESENT" }],
      })
      .expect(200);

    await ctx.agent
      .put(`/api/attendance/sessions/${sessionId}/edit`)
      .send({
        attendance: [{ student_id: ctx.student._id.toString(), status: "ABSENT" }],
      })
      .expect(200);
  });
});
