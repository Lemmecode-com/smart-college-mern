const request = require("supertest");
const mongoose = require("mongoose");
const {
  connectTestDb,
  clearTestDb,
  closeTestDb,
} = require("../setup/testDb");
const {
  createCollege,
  createUser,
  createDepartment,
  createCourse,
  createSubject,
} = require("../helpers/factories");
const app = require("../../app");
const Exam = require("../../src/models/exam.model");
const ExamSchedule = require("../../src/models/examSchedule.model");

describe("Exam Schedule Time Overlap Prevention (#617)", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  const baseSetup = async () => {
    const college = await createCollege({
      code: `OVL${Date.now()}`,
      email: `ovl.${Date.now()}@test.com`,
    });
    const coordinator = await createUser({
      email: `coord.ovl.${Date.now()}@test.com`,
      password: "Test@123",
      role: "EXAM_COORDINATOR",
      college_id: college._id,
      isActive: true,
    });

    const agent = request.agent(app);
    await agent
      .post("/api/auth/login")
      .send({ email: coordinator.email, password: "Test@123" })
      .expect(200);

    const department = await createDepartment({
      college_id: college._id,
      createdBy: new mongoose.Types.ObjectId(),
      name: "Computer Science",
      code: "CS",
      type: "ACADEMIC",
      status: "ACTIVE",
      programsOffered: ["UG"],
      startYear: 2020,
      sanctionedFacultyCount: 10,
      sanctionedStudentIntake: 60,
    });
    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      createdBy: new mongoose.Types.ObjectId(),
      name: "B.Tech CSE",
      code: `CSE${Date.now()}`,
      durationYears: 4,
      totalSemesters: 8,
    });
    const subjectA = await createSubject({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      semester: 3,
      name: "Mathematics",
      code: `MTH${Date.now()}`,
      subjectType: "THEORY",
      credits: 4,
      internalMaxMarks: 30,
      externalMaxMarks: 70,
      internalPassMarks: 12,
      externalPassMarks: 28,
    });
    const subjectB = await createSubject({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      semester: 3,
      name: "Physics",
      code: `PHY${Date.now()}`,
      subjectType: "THEORY",
      credits: 4,
      internalMaxMarks: 30,
      externalMaxMarks: 70,
      internalPassMarks: 12,
      externalPassMarks: 28,
    });

    const exam = await Exam.create({
      college_id: college._id,
      name: "Third Semester Exam",
      course_id: course._id,
      semester: 3,
      academicYear: "2027-28",
      subjects: [
        {
          subject: subjectA._id,
          subjectType: "THEORY",
          category: "REGULAR",
          originalSemester: 3,
        },
        {
          subject: subjectB._id,
          subjectType: "THEORY",
          category: "REGULAR",
          originalSemester: 3,
        },
      ],
      status: "DRAFT",
      createdBy: coordinator._id,
    });

    return { agent, college, coordinator, course, subjectA, subjectB, exam };
  };

  it("1. same date, overlapping times -> 409 SCHEDULE_TIME_OVERLAP", async () => {
    const { agent, exam, subjectA, subjectB } = await baseSetup();

    const res = await agent
      .post("/api/exam-schedule/")
      .send({
        exam_id: exam._id,
        subjects: [
          {
            subject: subjectA._id,
            category: "REGULAR",
            examDate: new Date("2027-11-10"),
            startTime: "10:00",
            endTime: "11:00",
            session: "FORENOON",
            room: "101",
          },
          {
            subject: subjectB._id,
            category: "REGULAR",
            examDate: new Date("2027-11-10"),
            startTime: "10:30",
            endTime: "11:30",
            session: "FORENOON",
            room: "102",
          },
        ],
      })
      .expect(409);

    expect(res.body.error.code).toBe("SCHEDULE_TIME_OVERLAP");
    expect(res.body.error.message).toContain("overlap");
    expect(res.body.error.message).toContain("Mathematics");
    expect(res.body.error.message).toContain("Physics");
    expect(res.body.error.message).toContain("2027-11-10");
  });

  it("2. same date, non-overlapping times -> success", async () => {
    const { agent, exam, subjectA, subjectB } = await baseSetup();

    const res = await agent
      .post("/api/exam-schedule/")
      .send({
        exam_id: exam._id,
        subjects: [
          {
            subject: subjectA._id,
            category: "REGULAR",
            examDate: new Date("2027-11-10"),
            startTime: "10:00",
            endTime: "11:00",
            session: "FORENOON",
            room: "101",
          },
          {
            subject: subjectB._id,
            category: "REGULAR",
            examDate: new Date("2027-11-10"),
            startTime: "11:00",
            endTime: "12:00",
            session: "FORENOON",
            room: "102",
          },
        ],
      })
      .expect(201);

    expect(res.body.schedule.status).toBe("DRAFT");
    expect(res.body.schedule.subjects.length).toBe(2);
  });

  it("3. same date, back-to-back (end == next start) -> success", async () => {
    const { agent, exam, subjectA, subjectB } = await baseSetup();

    const res = await agent
      .post("/api/exam-schedule/")
      .send({
        exam_id: exam._id,
        subjects: [
          {
            subject: subjectA._id,
            category: "REGULAR",
            examDate: new Date("2027-11-10"),
            startTime: "10:00",
            endTime: "11:00",
            session: "FORENOON",
            room: "101",
          },
          {
            subject: subjectB._id,
            category: "REGULAR",
            examDate: new Date("2027-11-10"),
            startTime: "11:00",
            endTime: "12:00",
            session: "FORENOON",
            room: "102",
          },
        ],
      })
      .expect(201);

    expect(res.body.schedule.status).toBe("DRAFT");
  });

  it("4. different dates, same times -> success", async () => {
    const { agent, exam, subjectA, subjectB } = await baseSetup();

    const res = await agent
      .post("/api/exam-schedule/")
      .send({
        exam_id: exam._id,
        subjects: [
          {
            subject: subjectA._id,
            category: "REGULAR",
            examDate: new Date("2027-11-10"),
            startTime: "10:00",
            endTime: "11:00",
            session: "FORENOON",
            room: "101",
          },
          {
            subject: subjectB._id,
            category: "REGULAR",
            examDate: new Date("2027-11-11"),
            startTime: "10:00",
            endTime: "11:00",
            session: "FORENOON",
            room: "102",
          },
        ],
      })
      .expect(201);

    expect(res.body.schedule.status).toBe("DRAFT");
  });

  it("5. update an existing draft into an overlap -> 409", async () => {
    const { agent, exam, subjectA, subjectB } = await baseSetup();

    // Create a valid draft schedule first (non-overlapping).
    await agent
      .post("/api/exam-schedule/")
      .send({
        exam_id: exam._id,
        subjects: [
          {
            subject: subjectA._id,
            category: "REGULAR",
            examDate: new Date("2027-11-10"),
            startTime: "10:00",
            endTime: "11:00",
            session: "FORENOON",
            room: "101",
          },
        ],
      })
      .expect(201);

    // Now update subject B into an overlapping slot on the same date.
    const res = await agent
      .put(`/api/exam-schedule/${exam._id}`)
      .send({
        subjects: [
          {
            subject: subjectA._id,
            category: "REGULAR",
            examDate: new Date("2027-11-10"),
            startTime: "10:00",
            endTime: "11:00",
          },
          {
            subject: subjectB._id,
            category: "REGULAR",
            examDate: new Date("2027-11-10"),
            startTime: "10:30",
            endTime: "11:30",
          },
        ],
      })
      .expect(409);

    expect(res.body.error.code).toBe("SCHEDULE_TIME_OVERLAP");
  });

  it("6. publish a draft that contains an overlap -> 409", async () => {
    const { agent, exam, subjectA, subjectB } = await baseSetup();

    // Create a draft schedule containing an overlap via direct DB insert
    // (bypassing create validation) to simulate a pre-existing bad draft.
    await ExamSchedule.create({
      exam_id: exam._id,
      college_id: exam.college_id,
      status: "DRAFT",
      subjects: [
        {
          subject: subjectA._id,
          category: "REGULAR",
          originalSemester: 3,
          examDate: new Date("2027-11-10"),
          startTime: "10:00",
          endTime: "11:00",
          session: "FORENOON",
          room: "101",
        },
        {
          subject: subjectB._id,
          category: "REGULAR",
          originalSemester: 3,
          examDate: new Date("2027-11-10"),
          startTime: "10:30",
          endTime: "11:30",
          session: "FORENOON",
          room: "102",
        },
      ],
      createdBy: new mongoose.Types.ObjectId(),
    });

    const res = await agent
      .post(`/api/exam-schedule/${exam._id}/publish`)
      .expect(409);

    expect(res.body.error.code).toBe("SCHEDULE_TIME_OVERLAP");

    // Confirm schedule is still DRAFT (not published).
    const schedule = await ExamSchedule.findOne({ exam_id: exam._id });
    expect(schedule.status).toBe("DRAFT");
  });

  it("7. entries with missing date/time are skipped by the overlap check", async () => {
    const { agent, exam, subjectA } = await baseSetup();

    const res = await agent
      .post("/api/exam-schedule/")
      .send({
        exam_id: exam._id,
        subjects: [
          {
            subject: subjectA._id,
            category: "REGULAR",
            // missing date and times -> skipped by overlap check
          },
        ],
      })
      .expect(201);

    expect(res.body.schedule.status).toBe("DRAFT");
  });

  it("8. same calendar date with different ISO timestamps -> 409 SCHEDULE_TIME_OVERLAP", async () => {
    const { agent, exam, subjectA, subjectB } = await baseSetup();

    const res = await agent
      .post("/api/exam-schedule/")
      .send({
        exam_id: exam._id,
        subjects: [
          {
            subject: subjectA._id,
            category: "REGULAR",
            examDate: "2027-11-10",
            startTime: "10:00",
            endTime: "11:00",
            session: "FORENOON",
          },
          {
            subject: subjectB._id,
            category: "REGULAR",
            examDate: "2027-11-10T09:30:00.000Z",
            startTime: "10:30",
            endTime: "11:30",
            session: "FORENOON",
          },
        ],
      })
      .expect(409);

    expect(res.body.error.code).toBe("SCHEDULE_TIME_OVERLAP");
    expect(res.body.error.message).toContain("2027-11-10");
  });
});
