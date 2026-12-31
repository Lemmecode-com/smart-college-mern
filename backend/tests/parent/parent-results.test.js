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
  createSubject,
  createStudent,
} = require("../helpers/factories");
const Exam = require("../../src/models/exam.model");
const SemesterResult = require("../../src/models/semesterResult.model");
const ParentGuardian = require("../../src/models/parentGuardian.model");
const app = require("../../app");

describe("Parent Student Results (Issue #568)", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  const setupParentAgent = async (collegeId, linkedStudents = []) => {
    const parentUser = await createUser({
      email: `parent.${Date.now()}.${Math.floor(Math.random() * 100000)}@test.com`,
      password: "Test@123",
      role: "PARENT_GUARDIAN",
      college_id: collegeId,
      isActive: true,
    });

    await ParentGuardian.create({
      user_id: parentUser._id,
      college_id: collegeId,
      student_ids: linkedStudents.map((s) => s._id),
      relation: "guardian",
    });

    const agent = request.agent(app);
    await agent
      .post("/api/auth/login")
      .send({ email: parentUser.email, password: "Test@123" })
      .expect(200);

    return { agent, parentUser };
  };

  it("returns only PUBLISHED results for a linked student", async () => {
    const college = await createCollege();
    const department = await createDepartment({ college_id: college._id });
    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      durationYears: 3,
      durationSemesters: 6,
    });
    const subject = await createSubject({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
    });

    const linkedStudent = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      currentSemester: 1,
    });

    const { agent, parentUser } = await setupParentAgent(college._id, [linkedStudent]);

    const exam1 = await Exam.create({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      name: "Semester 1 Exam",
      semester: 1,
      academicYear: "2025-2026",
      exam_type: "REGULAR",
      status: "PUBLISHED",
      createdBy: parentUser._id,
      subjects: [{ subject: subject._id, maxMarks: 100, passingMarks: 40 }],
    });

    const exam2 = await Exam.create({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      name: "Semester 2 Exam",
      semester: 2,
      academicYear: "2025-2026",
      exam_type: "REGULAR",
      status: "DRAFT",
      createdBy: parentUser._id,
      subjects: [{ subject: subject._id, maxMarks: 100, passingMarks: 40 }],
    });

    await SemesterResult.create({
      college_id: college._id,
      student_id: linkedStudent._id,
      exam_id: exam1._id,
      course_id: course._id,
      semester: 1,
      academicYear: "2025-2026",
      status: "PUBLISHED",
      createdBy: parentUser._id,
      overallResult: "PASS",
      totalMarks: 82,
      totalMaxMarks: 100,
      percentage: 82,
      subjects: [
        {
          subject: subject._id,
          subjectCode: subject.code,
          subjectName: subject.name,
          subjectType: "THEORY",
          internalMarks: 22,
          externalMarks: 60,
          totalMarks: 82,
          maxMarks: 100,
          passed: true,
          status: "PASS",
        },
      ],
    });

    await SemesterResult.create({
      college_id: college._id,
      student_id: linkedStudent._id,
      exam_id: exam2._id,
      course_id: course._id,
      semester: 2,
      academicYear: "2025-2026",
      status: "DRAFT",
      createdBy: parentUser._id,
      overallResult: "PASS",
      totalMarks: 70,
      totalMaxMarks: 100,
      percentage: 70,
      subjects: [],
    });

    const res = await agent
      .get(`/api/parent/student/${linkedStudent._id}/results`)
      .expect(200);

    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].semester).toBe(1);
    expect(res.body.data[0].totalMarks).toBe(82);
    expect(res.body.data[0].percentage).toBe(82);
    expect(res.body.data[0].overallResult).toBe("PASS");
  });

  it("denies access (403) when parent requests results for an unlinked student", async () => {
    const college = await createCollege();
    const department = await createDepartment({ college_id: college._id });
    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
    });

    const linkedStudent = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
    });
    const otherStudent = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
    });

    const { agent } = await setupParentAgent(college._id, [linkedStudent]);

    const res = await agent
      .get(`/api/parent/student/${otherStudent._id}/results`)
      .expect(403);

    expect(res.body.success).toBe(false);
  });

  it("returns consolidated result for a linked student", async () => {
    const college = await createCollege();
    const department = await createDepartment({ college_id: college._id });
    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      durationYears: 1,
      durationSemesters: 2,
    });

    const linkedStudent = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      currentSemester: 2,
    });

    const { agent } = await setupParentAgent(college._id, [linkedStudent]);

    const res = await agent
      .get(`/api/parent/student/${linkedStudent._id}/consolidated-result`)
      .expect(200);

    expect(res.body.success).toBe(true);
    expect(res.body.data).toBeDefined();
    expect(res.body.data.student.fullName).toBe(linkedStudent.fullName);
    expect(res.body.data.requiredSemesters).toEqual([1, 2]);
  });
});
