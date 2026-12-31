const request = require("supertest");
const mongoose = require("mongoose");
const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const {
  createCollege,
  createUser,
  createDepartment,
  createCourse,
  createSubject,
  createStudent,
  createTeacher,
} = require("../helpers/factories");
const Exam = require("../../src/models/exam.model");
const ExamSchedule = require("../../src/models/examSchedule.model");
const StudentMarks = require("../../src/models/studentMarks.model");
const app = require("../../app");

const IST_DATE_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const IST_TIME_FMT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

describe("Exam Marks Timing & Subject Removal Guards", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  const login = async (email) => {
    const agent = request.agent(app);
    await agent
      .post("/api/auth/login")
      .send({ email, password: "Test@123" })
      .expect(200);
    return agent;
  };

  const setupEnv = async () => {
    const college = await createCollege({
      code: `ETG${Date.now()}`,
      email: `etg.${Date.now()}@test.com`,
    });

    const coordinator = await createUser({
      email: `coord.etg.${Date.now()}@test.com`,
      password: "Test@123",
      role: "EXAM_COORDINATOR",
      college_id: college._id,
      isActive: true,
    });

    const department = await createDepartment({
      college_id: college._id,
      createdBy: coordinator._id,
    });

    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      createdBy: coordinator._id,
    });

    const teacherUser = await createUser({
      email: `teacher.etg.${Date.now()}@test.com`,
      password: "Test@123",
      role: "TEACHER",
      college_id: college._id,
      isActive: true,
    });

    const teacher = await createTeacher({
      college_id: college._id,
      department_id: department._id,
      user_id: teacherUser._id,
      createdBy: coordinator._id,
    });

    const subOngoing = await createSubject({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      teacher_id: teacher._id,
      name: "Ongoing Subject",
      code: `ONG-${Date.now()}`,
      semester: 3,
      subjectType: "THEORY",
      internalMaxMarks: 30,
      externalMaxMarks: 70,
      createdBy: coordinator._id,
    });

    const subEnded = await createSubject({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      teacher_id: teacher._id,
      name: "Ended Subject",
      code: `END-${Date.now()}`,
      semester: 3,
      subjectType: "THEORY",
      internalMaxMarks: 30,
      externalMaxMarks: 70,
      createdBy: coordinator._id,
    });

    const subUpcoming = await createSubject({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      teacher_id: teacher._id,
      name: "Upcoming Subject",
      code: `UPC-${Date.now()}`,
      semester: 3,
      subjectType: "THEORY",
      internalMaxMarks: 30,
      externalMaxMarks: 70,
      createdBy: coordinator._id,
    });

    const student = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      currentSemester: 3,
      createdBy: coordinator._id,
    });

    const coordinatorAgent = await login(coordinator.email);
    const teacherAgent = await login(teacherUser.email);

    return {
      college,
      coordinator,
      coordinatorAgent,
      teacherAgent,
      course,
      student,
      subOngoing,
      subEnded,
      subUpcoming,
    };
  };

  it("blocks marks entry when exam timetable is not published, upcoming, or currently ongoing, and allows once ended", async () => {
    const {
      college,
      coordinator,
      teacherAgent,
      course,
      student,
      subOngoing,
      subEnded,
      subUpcoming,
    } = await setupEnv();

    const now = new Date();
    const ongoingStart = new Date(now.getTime() - 30 * 60 * 1000);
    const ongoingEnd = new Date(now.getTime() + 60 * 60 * 1000);
    const endedDate = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);
    const upcomingDate = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);

    // Ensure ongoing window stays on the same IST calendar date if near midnight
    const ongoingDateStr = IST_DATE_FMT.format(now);
    const ongoingSameDay =
      IST_DATE_FMT.format(ongoingStart) === ongoingDateStr &&
      IST_DATE_FMT.format(ongoingEnd) === ongoingDateStr;

    const exam = await Exam.create({
      college_id: college._id,
      name: "Timing Guard Exam",
      course_id: course._id,
      semester: 3,
      academicYear: "2026-27",
      subjects: [
        { subject: subOngoing._id, category: "REGULAR", subjectType: "THEORY", internalMaxMarks: 30, externalMaxMarks: 70 },
        { subject: subEnded._id, category: "REGULAR", subjectType: "THEORY", internalMaxMarks: 30, externalMaxMarks: 70 },
        { subject: subUpcoming._id, category: "REGULAR", subjectType: "THEORY", internalMaxMarks: 30, externalMaxMarks: 70 },
      ],
      status: "PUBLISHED",
      createdBy: coordinator._id,
    });

    // 1. No ExamSchedule yet -> blocked
    const noSchedRes = await teacherAgent
      .post("/api/marks/bulk")
      .send({
        examId: exam._id,
        subjectId: subEnded._id,
        marks: [{ studentId: student._id, internalMarks: 20, externalMarks: 50 }],
      })
      .expect(409);
    expect(noSchedRes.body.error.code).toBe("EXAM_SCHEDULE_NOT_PUBLISHED");

    // Create PUBLISHED schedule
    const schedule = await ExamSchedule.create({
      exam_id: exam._id,
      college_id: college._id,
      status: "PUBLISHED",
      subjects: [
        {
          subject: subOngoing._id,
          examDate: new Date(`${ongoingDateStr}T00:00:00.000Z`),
          startTime: ongoingSameDay ? IST_TIME_FMT.format(ongoingStart) : "00:00",
          endTime: ongoingSameDay ? IST_TIME_FMT.format(ongoingEnd) : "23:59",
        },
        {
          subject: subEnded._id,
          examDate: endedDate,
          startTime: "09:00",
          endTime: "12:00",
        },
        {
          subject: subUpcoming._id,
          examDate: upcomingDate,
          startTime: "09:00",
          endTime: "12:00",
        },
      ],
    });
    expect(schedule).toBeDefined();

    // 2. Upcoming subject -> blocked
    const upcomingRoster = await teacherAgent
      .get("/api/marks/roster")
      .query({ examId: exam._id.toString(), subjectId: subUpcoming._id.toString() })
      .expect(200);
    expect(upcomingRoster.body.data.canEnterMarks).toBe(false);
    expect(upcomingRoster.body.data.timingStatus).toBe("UPCOMING");

    const upcomingSave = await teacherAgent
      .post("/api/marks/bulk")
      .send({
        examId: exam._id,
        subjectId: subUpcoming._id,
        marks: [{ studentId: student._id, internalMarks: 20, externalMarks: 50 }],
      })
      .expect(409);
    expect(upcomingSave.body.error.code).toBe("EXAM_NOT_STARTED");

    // 3. Ongoing subject -> blocked
    const ongoingRoster = await teacherAgent
      .get("/api/marks/roster")
      .query({ examId: exam._id.toString(), subjectId: subOngoing._id.toString() })
      .expect(200);
    expect(ongoingRoster.body.data.canEnterMarks).toBe(false);
    expect(ongoingRoster.body.data.timingStatus).toBe("ONGOING");

    const ongoingSave = await teacherAgent
      .post("/api/marks/bulk")
      .send({
        examId: exam._id,
        subjectId: subOngoing._id,
        marks: [{ studentId: student._id, internalMarks: 20, externalMarks: 50 }],
      })
      .expect(409);
    expect(ongoingSave.body.error.code).toBe("EXAM_ONGOING");

    // 4. Ended subject -> allowed
    const endedRoster = await teacherAgent
      .get("/api/marks/roster")
      .query({ examId: exam._id.toString(), subjectId: subEnded._id.toString() })
      .expect(200);
    expect(endedRoster.body.data.canEnterMarks).toBe(true);
    expect(endedRoster.body.data.timingStatus).toBe("ENDED");

    await teacherAgent
      .post("/api/marks/bulk")
      .send({
        examId: exam._id,
        subjectId: subEnded._id,
        marks: [{ studentId: student._id, internalMarks: 20, externalMarks: 50 }],
      })
      .expect(200);
  });

  it("blocks removing a subject when its exam is ongoing, ended, or has entered marks, and reports lock state in getExamById", async () => {
    const {
      college,
      coordinator,
      coordinatorAgent,
      course,
      student,
      subOngoing,
      subEnded,
      subUpcoming,
    } = await setupEnv();

    const now = new Date();
    const ongoingDateStr = IST_DATE_FMT.format(now);
    const ongoingStart = new Date(now.getTime() - 30 * 60 * 1000);
    const ongoingEnd = new Date(now.getTime() + 60 * 60 * 1000);
    const ongoingSameDay =
      IST_DATE_FMT.format(ongoingStart) === ongoingDateStr &&
      IST_DATE_FMT.format(ongoingEnd) === ongoingDateStr;

    const exam = await Exam.create({
      college_id: college._id,
      name: "Removal Lock Exam",
      course_id: course._id,
      semester: 3,
      academicYear: "2026-27",
      subjects: [
        { subject: subOngoing._id, category: "REGULAR", subjectType: "THEORY", internalMaxMarks: 30, externalMaxMarks: 70 },
        { subject: subEnded._id, category: "REGULAR", subjectType: "THEORY", internalMaxMarks: 30, externalMaxMarks: 70 },
        { subject: subUpcoming._id, category: "REGULAR", subjectType: "THEORY", internalMaxMarks: 30, externalMaxMarks: 70 },
      ],
      status: "PUBLISHED",
      createdBy: coordinator._id,
    });

    await ExamSchedule.create({
      exam_id: exam._id,
      college_id: college._id,
      status: "PUBLISHED",
      subjects: [
        {
          subject: subOngoing._id,
          examDate: new Date(`${ongoingDateStr}T00:00:00.000Z`),
          startTime: ongoingSameDay ? IST_TIME_FMT.format(ongoingStart) : "00:00",
          endTime: ongoingSameDay ? IST_TIME_FMT.format(ongoingEnd) : "23:59",
        },
        {
          subject: subEnded._id,
          examDate: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000),
          startTime: "09:00",
          endTime: "12:00",
        },
        {
          subject: subUpcoming._id,
          examDate: new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000),
          startTime: "09:00",
          endTime: "12:00",
        },
      ],
    });

    await StudentMarks.create({
      college_id: college._id,
      exam_id: exam._id,
      subject_id: subEnded._id,
      student_id: student._id,
      internalMarks: 22,
      externalMarks: 55,
      createdBy: coordinator._id,
    });

    // getExamById returns subjectRemovalLocks
    const getRes = await coordinatorAgent.get(`/api/exam/${exam._id}`).expect(200);
    expect(getRes.body.subjectRemovalLocks[String(subOngoing._id)].locked).toBe(true);
    expect(getRes.body.subjectRemovalLocks[String(subOngoing._id)].timingStatus).toBe("ONGOING");
    expect(getRes.body.subjectRemovalLocks[String(subEnded._id)].locked).toBe(true);
    expect(getRes.body.subjectRemovalLocks[String(subEnded._id)].timingStatus).toBe("ENDED");
    expect(getRes.body.subjectRemovalLocks[String(subEnded._id)].hasMarks).toBe(true);

    // Attempt to remove ongoing subject -> 409 SUBJECT_REMOVAL_BLOCKED
    const removeOngoing = await coordinatorAgent
      .put(`/api/exam/${exam._id}`)
      .send({ subjects: [subEnded._id, subUpcoming._id] })
      .expect(409);
    expect(removeOngoing.body.error.code).toBe("SUBJECT_REMOVAL_BLOCKED");

    // Attempt to remove ended subject -> 409 SUBJECT_REMOVAL_BLOCKED
    const removeEnded = await coordinatorAgent
      .put(`/api/exam/${exam._id}`)
      .send({ subjects: [subOngoing._id, subUpcoming._id] })
      .expect(409);
    expect(removeEnded.body.error.code).toBe("SUBJECT_REMOVAL_BLOCKED");

    // Attempt to remove upcoming subject while timetable is PUBLISHED -> 409 SUBJECT_REMOVAL_BLOCKED
    const removeUpcomingPublished = await coordinatorAgent
      .put(`/api/exam/${exam._id}`)
      .send({ subjects: [subOngoing._id, subEnded._id] })
      .expect(409);
    expect(removeUpcomingPublished.body.error.code).toBe("SUBJECT_REMOVAL_BLOCKED");
  });
});
