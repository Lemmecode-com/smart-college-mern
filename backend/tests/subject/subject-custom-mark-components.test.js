const request = require("supertest");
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
  createStudent,
} = require("../helpers/factories");
const Exam = require("../../src/models/exam.model");
const StudentMarks = require("../../src/models/studentMarks.model");
const SemesterResult = require("../../src/models/semesterResult.model");
const app = require("../../app");

describe("SUB-TC-002 — Custom markComponents[] End-to-End Flow", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  const setupContext = async () => {
    const college = await createCollege();
    const department = await createDepartment({ college_id: college._id });
    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      durationSemesters: 6,
    });

    const admin = await createUser({
      email: `admin.mc.${Date.now()}@test.com`,
      password: "Test@123",
      role: "COLLEGE_ADMIN",
      college_id: college._id,
      isActive: true,
    });
    const coordinator = await createUser({
      email: `coord.mc.${Date.now()}@test.com`,
      password: "Test@123",
      role: "EXAM_COORDINATOR",
      college_id: college._id,
      isActive: true,
    });

    const adminAgent = request.agent(app);
    await adminAgent
      .post("/api/auth/login")
      .send({ email: admin.email, password: "Test@123" })
      .expect(200);

    const coordAgent = request.agent(app);
    await coordAgent
      .post("/api/auth/login")
      .send({ email: coordinator.email, password: "Test@123" })
      .expect(200);

    return { college, department, course, adminAgent, coordAgent };
  };

  it("1. creates COMPOSITE subject with custom markComponents and rolls up bucket maxima", async () => {
    const { course, adminAgent } = await setupContext();

    const res = await adminAgent
      .post("/api/subjects")
      .send({
        course_id: course._id,
        name: "Applied ML",
        code: `AML-${Date.now()}`,
        semester: 3,
        credits: 4,
        subjectType: "COMPOSITE",
        passMarks: 45,
        markComponents: [
          { key: "unit_test", label: "Unit Test", bucket: "INTERNAL", maxMarks: 20, passMarks: 8 },
          { key: "lab_viva", label: "Lab Viva", bucket: "INTERNAL", maxMarks: 20, passMarks: null },
          { key: "end_sem", label: "End Semester", bucket: "EXTERNAL", maxMarks: 60, passMarks: null },
        ],
      })
      .expect(201);

    expect(res.body.subject.subjectType).toBe("COMPOSITE");
    expect(res.body.subject.internalMaxMarks).toBe(40);
    expect(res.body.subject.externalMaxMarks).toBe(60);
    expect(res.body.subject.passMarks).toBe(45);
    expect(res.body.subject.markComponents).toHaveLength(3);
    expect(res.body.subject.markComponents[0]).toMatchObject({
      key: "unit_test",
      label: "Unit Test",
      bucket: "INTERNAL",
      maxMarks: 20,
      passMarks: 8,
    });
  });

  it("2. rejects duplicate keys, EXTERNAL component on PRACTICAL, and passMarks > component maxMarks", async () => {
    const { course, adminAgent } = await setupContext();

    const dupRes = await adminAgent
      .post("/api/subjects")
      .send({
        course_id: course._id,
        name: "Dup Comp",
        code: `DUP-${Date.now()}`,
        semester: 2,
        credits: 4,
        subjectType: "THEORY",
        internalPassMarks: 10,
        externalPassMarks: 20,
        markComponents: [
          { key: "quiz", label: "Quiz 1", bucket: "INTERNAL", maxMarks: 25 },
          { key: "quiz", label: "Quiz 2", bucket: "EXTERNAL", maxMarks: 75 },
        ],
      })
      .expect(400);
    expect(dupRes.body.error.code).toBe("DUPLICATE_COMPONENT_KEY");

    const pracRes = await adminAgent
      .post("/api/subjects")
      .send({
        course_id: course._id,
        name: "Prac Bad Bucket",
        code: `PRB-${Date.now()}`,
        semester: 2,
        credits: 2,
        subjectType: "PRACTICAL",
        passMarks: 40,
        markComponents: [
          { key: "viva", label: "Viva", bucket: "EXTERNAL", maxMarks: 100 },
        ],
      })
      .expect(400);
    expect(pracRes.body.error.code).toBe("INVALID_COMPONENT_BUCKET");

    const passRes = await adminAgent
      .post("/api/subjects")
      .send({
        course_id: course._id,
        name: "Comp Pass Exceed",
        code: `CPE-${Date.now()}`,
        semester: 2,
        credits: 4,
        subjectType: "COMPOSITE",
        passMarks: 40,
        markComponents: [
          { key: "ia", label: "IA", bucket: "INTERNAL", maxMarks: 20, passMarks: 25 },
          { key: "ext", label: "Ext", bucket: "EXTERNAL", maxMarks: 80 },
        ],
      })
      .expect(400);
    expect(passRes.body.error.code).toBe("PASS_EXCEEDS_MAX");
  });

  it("3. clears markComponents when switching a subject back to standard mode", async () => {
    const { course, adminAgent } = await setupContext();

    const created = await adminAgent
      .post("/api/subjects")
      .send({
        course_id: course._id,
        name: "Custom Then Standard",
        code: `CTS-${Date.now()}`,
        semester: 3,
        credits: 4,
        subjectType: "COMPOSITE",
        passMarks: 40,
        markComponents: [
          { key: "ia", label: "IA", bucket: "INTERNAL", maxMarks: 30 },
          { key: "ext", label: "Ext", bucket: "EXTERNAL", maxMarks: 70 },
        ],
      })
      .expect(201);

    const updated = await adminAgent
      .put(`/api/subjects/${created.body.subject._id}`)
      .send({
        subjectType: "THEORY",
        internalMaxMarks: 30,
        externalMaxMarks: 70,
        internalPassMarks: 12,
        externalPassMarks: 28,
        markComponents: [],
      })
      .expect(200);

    expect(updated.subjectType || updated.body.subjectType).toBe("THEORY");
    expect(updated.body.markComponents).toBeUndefined();
  });

  it("4. snapshots markComponents onto Exam, validates/rolls up componentMarks in MarksEntry, and generates SemesterResult", async () => {
    const { college, department, course, adminAgent, coordAgent } = await setupContext();

    const studentPass = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      currentSemester: 3,
      status: "ENROLLED",
      fullName: "Aarav Pass",
    });
    const studentCompFail = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      currentSemester: 3,
      status: "ENROLLED",
      fullName: "Bhavna CompFail",
    });
    const studentPartial = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      currentSemester: 3,
      status: "ENROLLED",
      fullName: "Chirag Partial",
    });

    const subRes = await adminAgent
      .post("/api/subjects")
      .send({
        course_id: course._id,
        name: "Custom Systems",
        code: `CSY-${Date.now()}`,
        semester: 3,
        credits: 4,
        subjectType: "COMPOSITE",
        passMarks: 40,
        markComponents: [
          { key: "unit_test", label: "Unit Test", bucket: "INTERNAL", maxMarks: 20, passMarks: 8 },
          { key: "lab", label: "Lab Work", bucket: "INTERNAL", maxMarks: 20, passMarks: null },
          { key: "end_sem", label: "End Sem", bucket: "EXTERNAL", maxMarks: 60, passMarks: null },
        ],
      })
      .expect(201);
    const subjectId = subRes.body.subject._id;

    // Create & publish Exam (Exam Coordinator)
    const examRes = await coordAgent
      .post("/api/exam")
      .send({
        name: "Sem 3 Custom Exam",
        course_id: course._id,
        semester: 3,
        academicYear: "2026-27",
        subjects: [subjectId],
      })
      .expect(201);
    const examId = examRes.body.exam._id;

    expect(examRes.body.exam.subjects[0].markComponents).toHaveLength(3);

    await Exam.findByIdAndUpdate(examId, { status: "PUBLISHED" });

    // Confirm roster returns markComponents
    const rosterRes = await coordAgent
      .get(`/api/marks/roster?examId=${examId}&subjectId=${subjectId}`)
      .expect(200);
    expect(rosterRes.body.data.markComponents).toHaveLength(3);

    // Exceeding component maxMarks is rejected
    await coordAgent
      .post("/api/marks/bulk")
      .send({
        examId,
        subjectId,
        marks: [
          {
            studentId: studentPass._id,
            componentMarks: [
              { key: "unit_test", marks: 25 },
              { key: "lab", marks: 15 },
              { key: "end_sem", marks: 40 },
            ],
          },
        ],
      })
      .expect(400);

    // Save marks: PASS, component-threshold FAIL (total=66 >= 40, but unit_test=6 < 8), and INCOMPLETE
    await coordAgent
      .post("/api/marks/bulk")
      .send({
        examId,
        subjectId,
        marks: [
          {
            studentId: studentPass._id,
            componentMarks: [
              { key: "unit_test", marks: 16 },
              { key: "lab", marks: 18 },
              { key: "end_sem", marks: 50 },
            ],
          },
          {
            studentId: studentCompFail._id,
            componentMarks: [
              { key: "unit_test", marks: 6 },
              { key: "lab", marks: 15 },
              { key: "end_sem", marks: 45 },
            ],
          },
          {
            studentId: studentPartial._id,
            componentMarks: [
              { key: "unit_test", marks: 12 },
              { key: "lab", marks: null },
              { key: "end_sem", marks: 35 },
            ],
          },
        ],
      })
      .expect(200);

    const savedPass = await StudentMarks.findOne({
      exam_id: examId,
      subject_id: subjectId,
      student_id: studentPass._id,
    });
    expect(savedPass.internalMarks).toBe(34);
    expect(savedPass.externalMarks).toBe(50);
    expect(savedPass.componentMarks).toHaveLength(3);

    const savedPartial = await StudentMarks.findOne({
      exam_id: examId,
      subject_id: subjectId,
      student_id: studentPartial._id,
    });
    // Internal bucket has a missing component -> rolled up internalMarks stays null (never coerced to 0)
    expect(savedPartial.internalMarks).toBeNull();
    expect(savedPartial.externalMarks).toBe(35);

    // Generate SemesterResults and inspect outcomes + snapshotted componentMarks
    await coordAgent
      .post("/api/results/generate")
      .send({ examId, studentId: studentPass._id })
      .expect(200);
    await coordAgent
      .post("/api/results/generate")
      .send({ examId, studentId: studentCompFail._id })
      .expect(200);
    await coordAgent
      .post("/api/results/generate")
      .send({ examId, studentId: studentPartial._id })
      .expect(200);

    const resPass = await SemesterResult.findOne({ exam_id: examId, student_id: studentPass._id });
    expect(resPass.overallResult).toBe("PASS");
    expect(resPass.subjects[0].internalMarks).toBe(34);
    expect(resPass.subjects[0].externalMarks).toBe(50);
    expect(resPass.subjects[0].totalMarks).toBe(84);
    expect(resPass.subjects[0].componentMarks).toHaveLength(3);

    const resFail = await SemesterResult.findOne({ exam_id: examId, student_id: studentCompFail._id });
    expect(resFail.overallResult).toBe("FAIL");
    expect(resFail.subjects[0].totalMarks).toBe(66);
    expect(resFail.subjects[0].componentMarks[0].passed).toBe(false);

    const resPartial = await SemesterResult.findOne({ exam_id: examId, student_id: studentPartial._id });
    expect(resPartial.overallResult).toBe("INCOMPLETE");
    expect(resPartial.subjects[0].status).toBe("INCOMPLETE");
  });
});
