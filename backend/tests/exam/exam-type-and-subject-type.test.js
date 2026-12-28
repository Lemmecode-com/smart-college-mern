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
  createTeacher,
  createStudent,
  createDepartment,
  createCourse,
  createSubject,
} = require("../helpers/factories");
const app = require("../../app");
const Exam = require("../../src/models/exam.model");
const ExamSchedule = require("../../src/models/examSchedule.model");
const Student = require("../../src/models/student.model");
const StudentMarks = require("../../src/models/studentMarks.model");
const SemesterResult = require("../../src/models/semesterResult.model");
const Subject = require("../../src/models/subject.model");

describe("Exam Type & Subject-wise Type Configuration", () => {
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
      code: `ET${Date.now()}`,
      email: `examtype.${Date.now()}@test.com`,
    });
    const coordinator = await createUser({
      email: `coord.et.${Date.now()}@test.com`,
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
      createdBy: coordinator._id,
      name: "Computer Science",
      code: "CS",
    });

    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      createdBy: coordinator._id,
      name: "B.Tech CSE",
      code: `CSE${Date.now()}`,
      durationSemesters: 8,
    });

    const theorySubject = await createSubject({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      createdBy: coordinator._id,
      name: "Algorithms",
      code: `ALG${Date.now()}`,
      semester: 3,
      credits: 4,
      subjectType: "THEORY",
      internalMaxMarks: 30,
      externalMaxMarks: 70,
      internalPassMarks: 12,
      externalPassMarks: 28,
    });

    const legacySubject = await createSubject({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      createdBy: coordinator._id,
      name: "Legacy Elective",
      code: `LEG${Date.now()}`,
      semester: 3,
      credits: 3,
    });

    return {
      college,
      coordinator,
      agent,
      department,
      course,
      theorySubject,
      legacySubject,
    };
  };

  it("1. defaults exam_type to REGULAR, rejects creating SUPPLEMENTARY or RE_EXAM, and rejects invalid exam_type", async () => {
    const { agent, course, theorySubject } = await baseSetup();

    const defRes = await agent
      .post("/api/exam")
      .send({
        name: "Default Regular Exam",
        course_id: course._id,
        semester: 3,
        academicYear: "2026-27",
        subjects: [theorySubject._id],
      })
      .expect(201);
    expect(defRes.body.exam.exam_type).toBe("REGULAR");

    const suppRes = await agent
      .post("/api/exam")
      .send({
        name: "Winter Supplementary",
        exam_type: "SUPPLEMENTARY",
        course_id: course._id,
        semester: 3,
        academicYear: "2026-27",
        subjects: [theorySubject._id],
      })
      .expect(400);
    expect(suppRes.body.error.code).toBe("EXAM_TYPE_NOT_ALLOWED");

    const reRes = await agent
      .post("/api/exam")
      .send({
        name: "Spring Re-exam",
        exam_type: "RE_EXAM",
        course_id: course._id,
        semester: 3,
        academicYear: "2026-27",
        subjects: [theorySubject._id],
      })
      .expect(400);
    expect(reRes.body.error.code).toBe("EXAM_TYPE_NOT_ALLOWED");

    const badRes = await agent
      .post("/api/exam")
      .send({
        name: "Invalid Type Exam",
        exam_type: "SPECIAL_INVALID",
        course_id: course._id,
        semester: 3,
        academicYear: "2026-27",
        subjects: [theorySubject._id],
      })
      .expect(400);
    expect(badRes.body.error.code).toBe("INVALID_EXAM_TYPE");
  });

  it("2. blocks changing an exam to SUPPLEMENTARY or RE_EXAM and applies duplicate published timetable check in updateExam (excluding self)", async () => {
    const { agent, college, coordinator, course, theorySubject } =
      await baseSetup();

    const regRes = await agent
      .post("/api/exam")
      .send({
        name: "Sem 3 Regular",
        exam_type: "REGULAR",
        course_id: course._id,
        semester: 3,
        academicYear: "2026-27",
        subjects: [theorySubject._id],
      })
      .expect(201);

    const regExamId = regRes.body.exam._id;

    // Cannot change an existing REGULAR exam to SUPPLEMENTARY or RE_EXAM
    const changeToSupp = await agent
      .put(`/api/exam/${regExamId}`)
      .send({ exam_type: "SUPPLEMENTARY" })
      .expect(400);
    expect(changeToSupp.body.error.code).toBe("EXAM_TYPE_NOT_ALLOWED");

    const changeToRe = await agent
      .put(`/api/exam/${regExamId}`)
      .send({ exam_type: "RE_EXAM" })
      .expect(400);
    expect(changeToRe.body.error.code).toBe("EXAM_TYPE_NOT_ALLOWED");

    await ExamSchedule.create({
      exam_id: regExamId,
      college_id: college._id,
      status: "PUBLISHED",
      subjects: [
        {
          subject: theorySubject._id,
          examDate: new Date("2026-11-10"),
          startTime: "10:00",
          endTime: "13:00",
        },
      ],
      createdBy: coordinator._id,
    });
    await Exam.findByIdAndUpdate(regExamId, { status: "PUBLISHED" });

    // Editing the published exam itself succeeds (excluded by current exam id)
    const selfUpdate = await agent
      .put(`/api/exam/${regExamId}`)
      .send({
        name: "Sem 3 Regular Updated",
        exam_type: "REGULAR",
      })
      .expect(200);
    expect(selfUpdate.body.name).toBe("Sem 3 Regular Updated");

    // Duplicate REGULAR creation is blocked
    const dupReg = await agent
      .post("/api/exam")
      .send({
        name: "Sem 3 Regular Duplicate",
        exam_type: "REGULAR",
        course_id: course._id,
        semester: 3,
        academicYear: "2026-27",
        subjects: [theorySubject._id],
      })
      .expect(400);
    expect(dupReg.body.error.code).toBe("TIMETABLE_ALREADY_PUBLISHED");

    // Moving another DRAFT exam into the same term/type is blocked with TIMETABLE_ALREADY_PUBLISHED
    const otherDraft = await agent
      .post("/api/exam")
      .send({
        name: "Next Year Regular Draft",
        exam_type: "REGULAR",
        course_id: course._id,
        semester: 3,
        academicYear: "2027-28",
        subjects: [theorySubject._id],
      })
      .expect(201);

    const moveConflict = await agent
      .put(`/api/exam/${otherDraft.body.exam._id}`)
      .send({ academicYear: "2026-27" })
      .expect(400);
    expect(moveConflict.body.error.code).toBe("TIMETABLE_ALREADY_PUBLISHED");

    // Existing legacy SUPPLEMENTARY exam in same term: renaming succeeds, switching to REGULAR hits published REGULAR conflict, switching to RE_EXAM is rejected
    const legacySupp = await Exam.create({
      college_id: college._id,
      name: "Sem 3 Supplementary",
      exam_type: "SUPPLEMENTARY",
      course_id: course._id,
      semester: 3,
      academicYear: "2026-27",
      subjects: [
        {
          subject: theorySubject._id,
          category: "REGULAR",
          subjectType: "THEORY",
          internalMaxMarks: 30,
          externalMaxMarks: 70,
          internalPassMarks: 12,
          externalPassMarks: 28,
        },
      ],
      status: "DRAFT",
      createdBy: coordinator._id,
    });

    const renameSupp = await agent
      .put(`/api/exam/${legacySupp._id}`)
      .send({ name: "Sem 3 Supplementary Updated", exam_type: "SUPPLEMENTARY" })
      .expect(200);
    expect(renameSupp.body.exam_type).toBe("SUPPLEMENTARY");
    expect(renameSupp.body.name).toBe("Sem 3 Supplementary Updated");

    const suppToRe = await agent
      .put(`/api/exam/${legacySupp._id}`)
      .send({ exam_type: "RE_EXAM" })
      .expect(400);
    expect(suppToRe.body.error.code).toBe("EXAM_TYPE_NOT_ALLOWED");

    const suppToRegConflict = await agent
      .put(`/api/exam/${legacySupp._id}`)
      .send({ exam_type: "REGULAR" })
      .expect(400);
    expect(suppToRegConflict.body.error.code).toBe("TIMETABLE_ALREADY_PUBLISHED");
  });

  it("3. requires valid marks config when overriding subjectType and does not guess missing values", async () => {
    const { agent, course, theorySubject, legacySubject } = await baseSetup();

    // Missing passMarks when overriding THEORY -> PRACTICAL must fail
    const missingPass = await agent
      .post("/api/exam")
      .send({
        name: "Override Missing Marks",
        course_id: course._id,
        semester: 3,
        academicYear: "2026-27",
        subjects: [
          {
            subject: theorySubject._id,
            category: "REGULAR",
            subjectType: "PRACTICAL",
            internalMaxMarks: 50,
          },
        ],
      })
      .expect(400);
    expect(missingPass.body.error.code).toBe("MISSING_EXAM_CONFIG");

    // Valid COMPOSITE override succeeds without modifying Subject master
    const validRes = await agent
      .post("/api/exam")
      .send({
        name: "Override Valid Composite",
        course_id: course._id,
        semester: 3,
        academicYear: "2026-27",
        subjects: [
          {
            subject: theorySubject._id,
            category: "REGULAR",
            subjectType: "COMPOSITE",
            internalMaxMarks: 40,
            externalMaxMarks: 60,
            passMarks: 45,
          },
          {
            subject: legacySubject._id,
            category: "REGULAR",
          },
        ],
      })
      .expect(201);

    const examSubs = validRes.body.exam.subjects;
    expect(examSubs[0].subjectType).toBe("COMPOSITE");
    expect(examSubs[0].internalMaxMarks).toBe(40);
    expect(examSubs[0].externalMaxMarks).toBe(60);
    expect(examSubs[0].passMarks).toBe(45);
    expect(examSubs[0].internalPassMarks).toBeUndefined();
    expect(examSubs[1].subjectType).toBeUndefined();

    // Master subject remains THEORY
    const refreshedMaster = await Subject.findById(theorySubject._id);
    expect(refreshedMaster.subjectType).toBe("THEORY");
  });

  it("4. preserves existing RE_EXAM/SUPPLEMENTARY exam_type and overridden subjectType when updating unrelated exam details", async () => {
    const { agent, college, coordinator, course, theorySubject } =
      await baseSetup();

    const created = await Exam.create({
      college_id: college._id,
      name: "Initial Re-exam",
      exam_type: "RE_EXAM",
      course_id: course._id,
      semester: 3,
      academicYear: "2026-27",
      subjects: [
        {
          subject: theorySubject._id,
          category: "REGULAR",
          subjectType: "PRACTICAL",
          internalMaxMarks: 100,
          passMarks: 40,
        },
      ],
      status: "DRAFT",
      createdBy: coordinator._id,
    });

    const examId = created._id;

    // Update only name while preserving RE_EXAM and subject config
    const updated = await agent
      .put(`/api/exam/${examId}`)
      .send({
        name: "Renamed Re-exam",
        subjects: [
          {
            subject: theorySubject._id,
            category: "REGULAR",
            subjectType: "PRACTICAL",
          },
        ],
      })
      .expect(200);

    expect(updated.body.name).toBe("Renamed Re-exam");
    expect(updated.body.exam_type).toBe("RE_EXAM");
    expect(updated.body.subjects[0].subjectType).toBe("PRACTICAL");
    expect(updated.body.subjects[0].internalMaxMarks).toBe(100);
    expect(updated.body.subjects[0].passMarks).toBe(40);
  });

  it("5. blocks exam_type and subjectType changes once marks are entered or results are published", async () => {
    const { agent, college, coordinator, department, course, theorySubject } =
      await baseSetup();

    const created = await agent
      .post("/api/exam")
      .send({
        name: "Locked Type Test",
        exam_type: "REGULAR",
        course_id: course._id,
        semester: 3,
        academicYear: "2026-27",
        subjects: [theorySubject._id],
      })
      .expect(201);

    const examId = created.body.exam._id;
    const student = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      currentSemester: 3,
    });

    // Before marks/results -> unlocked
    const preGet = await agent.get(`/api/exam/${examId}`).expect(200);
    expect(preGet.body.isTypeConfigLocked).toBe(false);

    // Enter marks
    await StudentMarks.create({
      college_id: college._id,
      exam_id: examId,
      subject_id: theorySubject._id,
      student_id: student._id,
      internalMarks: 20,
      externalMarks: 50,
      createdBy: coordinator._id,
    });

    const afterMarksGet = await agent.get(`/api/exam/${examId}`).expect(200);
    expect(afterMarksGet.body.hasEnteredMarks).toBe(true);
    expect(afterMarksGet.body.isTypeConfigLocked).toBe(true);

    // Block exam_type change
    const blockExamType = await agent
      .put(`/api/exam/${examId}`)
      .send({ exam_type: "SUPPLEMENTARY" })
      .expect(409);
    expect(blockExamType.body.error.code).toBe("EXAM_TYPE_LOCKED");

    // Block subjectType change
    const blockSubjType = await agent
      .put(`/api/exam/${examId}`)
      .send({
        subjects: [
          {
            subject: theorySubject._id,
            category: "REGULAR",
            subjectType: "PRACTICAL",
            internalMaxMarks: 50,
            passMarks: 20,
          },
        ],
      })
      .expect(409);
    expect(blockSubjType.body.error.code).toBe("SUBJECT_TYPE_LOCKED");

    // Unrelated update (name) still succeeds
    const renameRes = await agent
      .put(`/api/exam/${examId}`)
      .send({
        name: "Locked Type Test Renamed",
        exam_type: "REGULAR",
        subjects: [{ subject: theorySubject._id, category: "REGULAR", subjectType: "THEORY" }],
      })
      .expect(200);
    expect(renameRes.body.name).toBe("Locked Type Test Renamed");

    // Also verify published results alone lock type changes
    await StudentMarks.deleteMany({ exam_id: examId });
    await SemesterResult.create({
      college_id: college._id,
      student_id: student._id,
      exam_id: examId,
      course_id: course._id,
      semester: 3,
      academicYear: "2026-27",
      subjects: [],
      totalSubjects: 0,
      passedSubjects: 0,
      failedSubjects: 0,
      incompleteSubjects: 0,
      overallResult: "INCOMPLETE",
      status: "PUBLISHED",
      createdBy: coordinator._id,
    });

    const afterPubGet = await agent.get(`/api/exam/${examId}`).expect(200);
    expect(afterPubGet.body.hasPublishedResults).toBe(true);
    expect(afterPubGet.body.isTypeConfigLocked).toBe(true);

    const blockAfterPub = await agent
      .put(`/api/exam/${examId}`)
      .send({ exam_type: "RE_EXAM" })
      .expect(409);
    expect(blockAfterPub.body.error.code).toBe("EXAM_TYPE_LOCKED");
  });

  it("6. published exam & schedule endpoints return exam_type and exam-level subjectType for Student", async () => {
    const { college, coordinator, department, course, legacySubject } =
      await baseSetup();

    const student = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      currentSemester: 3,
      status: "APPROVED",
    });
    const studentUser = await createUser({
      email: `stu.et.${Date.now()}@test.com`,
      password: "Test@123",
      role: "STUDENT",
      college_id: college._id,
      isActive: true,
    });
    await Student.findByIdAndUpdate(student._id, { user_id: studentUser._id });

    const exam = await Exam.create({
      college_id: college._id,
      name: "Sem 3 Re-exam",
      exam_type: "RE_EXAM",
      course_id: course._id,
      semester: 3,
      academicYear: "2026-27",
      subjects: [
        {
          subject: legacySubject._id,
          subjectType: "COMPOSITE",
          category: "REGULAR",
          originalSemester: 3,
          internalMaxMarks: 40,
          externalMaxMarks: 60,
          passMarks: 40,
        },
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
          subject: legacySubject._id,
          category: "REGULAR",
          originalSemester: 3,
          examDate: new Date("2026-12-01"),
          startTime: "10:00",
          endTime: "13:00",
          session: "FORENOON",
          room: "Lab 1",
        },
      ],
      createdBy: coordinator._id,
    });

    const studentAgent = request.agent(app);
    await studentAgent
      .post("/api/auth/login")
      .send({ email: studentUser.email, password: "Test@123" })
      .expect(200);

    const listRes = await studentAgent.get("/api/exam/published").expect(200);
    expect(listRes.body.data[0].exam_type).toBe("RE_EXAM");
    expect(listRes.body.data[0].subjects[0].subjectType).toBe("COMPOSITE");

    const schedRes = await studentAgent
      .get(`/api/exam-schedule/published/${exam._id}`)
      .expect(200);
    expect(schedRes.body.data.exam.exam_type).toBe("RE_EXAM");
    expect(schedRes.body.data.schedule.subjects[0].subjectType).toBe("COMPOSITE");

    const byIdRes = await studentAgent
      .get(`/api/exam/published/${exam._id}`)
      .expect(200);
    expect(byIdRes.body.data.exam.exam_type).toBe("RE_EXAM");
    expect(byIdRes.body.data.schedule.exam_id.exam_type).toBe("RE_EXAM");
    expect(byIdRes.body.data.schedule.subjects[0].subjectType).toBe("COMPOSITE");
  });
});
