const request = require("supertest");
const mongoose = require("mongoose");
const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const { createCollege, createUser, createTeacher, createStudent } = require("../helpers/factories");
const app = require("../../app");

const Department = require("../../src/models/department.model");
const Course = require("../../src/models/course.model");
const Timetable = require("../../src/models/timetable.model");
const Student = require("../../src/models/student.model");
const FeeStructure = require("../../src/models/feeStructure.model");

describe("HOD ROLE & DIVISION ASSIGNMENT WORKFLOW VERIFICATION", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  // Helper to set up College, Admin, HOD, Depts, Course, and FeeStructure
  async function setupEnvironment() {
    const college = await createCollege({
      code: "hdcol",
      email: "hdcol@test.com",
      name: "HOD Division College",
      setupCompleted: true,
    });

    const admin = await createUser({
      email: "admin@hdcol.test.com",
      password: "Test@123",
      role: "COLLEGE_ADMIN",
      college_id: college._id,
      isActive: true,
    });

    // Department A (Computer Science)
    const deptA = await Department.create({
      college_id: college._id,
      name: "Computer Science",
      code: "CSD",
      type: "ACADEMIC",
      status: "ACTIVE",
      programsOffered: ["UG"],
      startYear: 2024,
      sanctionedFacultyCount: 5,
      sanctionedStudentIntake: 60,
      createdBy: admin._id,
    });

    // Department B (Mechanical Engineering)
    const deptB = await Department.create({
      college_id: college._id,
      name: "Mechanical Engineering",
      code: "MED",
      type: "ACADEMIC",
      status: "ACTIVE",
      programsOffered: ["UG"],
      startYear: 2024,
      sanctionedFacultyCount: 5,
      sanctionedStudentIntake: 60,
      createdBy: admin._id,
    });

    // Course for Dept A
    const courseA = await Course.create({
      college_id: college._id,
      department_id: deptA._id,
      name: "B.Tech Computer Science",
      code: "BTCS",
      type: "THEORY",
      status: "ACTIVE",
      programLevel: "UG",
      durationSemesters: 8,
      durationYears: 4,
      credits: 160,
      maxStudents: 60,
      yearLabels: ["Year 1"],
      createdBy: admin._id,
    });

    // Course for Dept B
    const courseB = await Course.create({
      college_id: college._id,
      department_id: deptB._id,
      name: "B.Tech Mechanical",
      code: "BTME",
      type: "THEORY",
      status: "ACTIVE",
      programLevel: "UG",
      durationSemesters: 8,
      durationYears: 4,
      credits: 160,
      maxStudents: 60,
      yearLabels: ["Year 1"],
      createdBy: admin._id,
    });

    // Fee structure for course A
    await FeeStructure.create({
      college_id: college._id,
      course_id: courseA._id,
      category: "GEN",
      academicYear: "2026-2027",
      totalFee: 60000,
      feeComponents: [{ name: "Tuition", amount: 60000 }],
      createdBy: admin._id,
    });

    // HOD User & Teacher for Dept A
    const hodUser = await createUser({
      email: "hod.cs@hdcol.test.com",
      password: "Test@123",
      role: "HOD",
      college_id: college._id,
      isActive: true,
    });

    const hodTeacher = await createTeacher({
      user_id: hodUser._id,
      email: hodUser.email,
      name: "Dr. Alan Turing",
      role: "HOD",
      college_id: college._id,
      department_id: deptA._id,
      status: "ACTIVE",
      createdBy: admin._id,
    });

    // Link deptA to HOD
    deptA.hod_id = hodTeacher._id;
    await deptA.save();

    return { college, admin, deptA, deptB, courseA, courseB, hodUser, hodTeacher };
  }

  // ── 1. HOD successfully creates timetable with Division "A" ──
  it("1. HOD successfully creates a timetable with division 'A'", async () => {
    const { deptA, courseA, hodUser } = await setupEnvironment();

    const hodAgent = request.agent(app);
    await hodAgent.post("/api/auth/login").send({ email: hodUser.email, password: "Test@123" }).expect(200);

    const res = await hodAgent
      .post("/api/timetable")
      .send({
        department_id: deptA._id.toString(),
        course_id: courseA._id.toString(),
        semester: 1,
        academicYear: "2026-2027",
        division: "A",
      })
      .expect(201);

    expect(res.body.success).toBe(true);
    expect(res.body.data.timetable).toBeDefined();
    expect(res.body.data.timetable.division).toBe("A");
    expect(res.body.data.timetable.semester).toBe(1);

    // Verify stored in DB
    const saved = await Timetable.findOne({ course_id: courseA._id, division: "A" });
    expect(saved).toBeDefined();
    expect(saved.division).toBe("A");
  });

  // ── 2. Negative: HOD cannot create timetable for another department ──
  it("2. Negative: HOD cannot create a timetable for another department", async () => {
    const { deptB, courseB, hodUser } = await setupEnvironment();

    const hodAgent = request.agent(app);
    await hodAgent.post("/api/auth/login").send({ email: hodUser.email, password: "Test@123" }).expect(200);

    // Attempt to create timetable for Department B (where user is not HOD)
    const res = await hodAgent
      .post("/api/timetable")
      .send({
        department_id: deptB._id.toString(),
        course_id: courseB._id.toString(),
        semester: 1,
        academicYear: "2026-2027",
        division: "A",
      })
      .expect(403);

    expect(res.body.message).toMatch(/Access denied: You can only create timetables for your own department/);
  });

  // ── 3. Admin assigns valid division to an approved student ──
  it("3. Admin assigns valid division to an approved student (PUT /api/students/:id)", async () => {
    const { college, admin, deptA, courseA, hodUser } = await setupEnvironment();

    // 1. HOD creates Timetable with division "A"
    const hodAgent = request.agent(app);
    await hodAgent.post("/api/auth/login").send({ email: hodUser.email, password: "Test@123" }).expect(200);
    await hodAgent
      .post("/api/timetable")
      .send({
        department_id: deptA._id.toString(),
        course_id: courseA._id.toString(),
        semester: 1,
        academicYear: "2026-2027",
        division: "A",
      })
      .expect(201);

    // 2. Create APPROVED student
    const student = await createStudent({
      college_id: college._id,
      department_id: deptA._id,
      course_id: courseA._id,
      email: "approved.stu@test.com",
      status: "APPROVED",
      category: "GEN",
      admissionYear: 2026,
      currentSemester: 1,
      currentAcademicYear: "2026-2027",
      division: null,
    });

    // 3. Admin logs in and assigns division "A"
    const adminAgent = request.agent(app);
    await adminAgent.post("/api/auth/login").send({ email: admin.email, password: "Test@123" }).expect(200);

    const res = await adminAgent
      .put(`/api/students/${student._id}`)
      .send({ division: "A" })
      .expect(200);

    expect(res.body.data.student.division).toBe("A");

    const updated = await Student.findById(student._id);
    expect(updated.division).toBe("A");
  });

  // ── 4. Admin assigning invalid division not in timetable fails ──
  it("4. Admin assigning invalid division not in timetable fails (400 INVALID_DIVISION)", async () => {
    const { college, admin, deptA, courseA, hodUser } = await setupEnvironment();

    // HOD only created timetable for division "A"
    const hodAgent = request.agent(app);
    await hodAgent.post("/api/auth/login").send({ email: hodUser.email, password: "Test@123" }).expect(200);
    await hodAgent
      .post("/api/timetable")
      .send({
        department_id: deptA._id.toString(),
        course_id: courseA._id.toString(),
        semester: 1,
        academicYear: "2026-2027",
        division: "A",
      })
      .expect(201);

    const student = await createStudent({
      college_id: college._id,
      department_id: deptA._id,
      course_id: courseA._id,
      email: "divtest@test.com",
      status: "APPROVED",
      category: "GEN",
      admissionYear: 2026,
      currentSemester: 1,
      currentAcademicYear: "2026-2027",
      division: null,
    });

    const adminAgent = request.agent(app);
    await adminAgent.post("/api/auth/login").send({ email: admin.email, password: "Test@123" }).expect(200);

    // Try assigning "Z" which doesn't exist in timetable
    const res = await adminAgent
      .put(`/api/students/${student._id}`)
      .send({ division: "Z" })
      .expect(400);

    expect(res.body.code).toBe("INVALID_DIVISION");
  });

  // ── 5. Admin cannot assign division to a PENDING student ──
  it("5. Admin cannot assign division to a PENDING student (400 INVALID_STATUS_FOR_DIVISION_CHANGE)", async () => {
    const { college, admin, deptA, courseA } = await setupEnvironment();

    const pendingStudent = await createStudent({
      college_id: college._id,
      department_id: deptA._id,
      course_id: courseA._id,
      email: "pending.stu@test.com",
      status: "PENDING",
      category: "GEN",
      admissionYear: 2026,
      currentSemester: 1,
      currentAcademicYear: "2026-2027",
      division: null,
    });

    const adminAgent = request.agent(app);
    await adminAgent.post("/api/auth/login").send({ email: admin.email, password: "Test@123" }).expect(200);

    const res = await adminAgent
      .put(`/api/students/${pendingStudent._id}`)
      .send({ division: "A" })
      .expect(400);

    expect(res.body.code).toBe("INVALID_STATUS_FOR_DIVISION_CHANGE");
    expect(res.body.message).toMatch(/Please approve the student first/);
  });

  // ── 6. Admin bulk assigns division to approved students ──
  it("6. Admin bulk assigns division to approved students (POST /api/students/bulk-assign-division)", async () => {
    const { college, admin, deptA, courseA, hodUser } = await setupEnvironment();

    // HOD creates timetable with division "B"
    const hodAgent = request.agent(app);
    await hodAgent.post("/api/auth/login").send({ email: hodUser.email, password: "Test@123" }).expect(200);
    await hodAgent
      .post("/api/timetable")
      .send({
        department_id: deptA._id.toString(),
        course_id: courseA._id.toString(),
        semester: 1,
        academicYear: "2026-2027",
        division: "B",
      })
      .expect(201);

    const stu1 = await createStudent({
      college_id: college._id,
      department_id: deptA._id,
      course_id: courseA._id,
      email: "bulk1@test.com",
      status: "APPROVED",
      category: "GEN",
      admissionYear: 2026,
      currentSemester: 1,
      currentAcademicYear: "2026-2027",
    });

    const stu2 = await createStudent({
      college_id: college._id,
      department_id: deptA._id,
      course_id: courseA._id,
      email: "bulk2@test.com",
      status: "APPROVED",
      category: "GEN",
      admissionYear: 2026,
      currentSemester: 1,
      currentAcademicYear: "2026-2027",
    });

    const adminAgent = request.agent(app);
    await adminAgent.post("/api/auth/login").send({ email: admin.email, password: "Test@123" }).expect(200);

    const res = await adminAgent
      .post("/api/students/bulk-assign-division")
      .send({
        studentIds: [stu1._id.toString(), stu2._id.toString()],
        division: "B",
      })
      .expect(200);

    expect(res.body.data.updatedCount).toBe(2);
    expect(res.body.data.failedCount).toBe(0);

    const updated1 = await Student.findById(stu1._id);
    const updated2 = await Student.findById(stu2._id);
    expect(updated1.division).toBe("B");
    expect(updated2.division).toBe("B");
  });

  // ── 7. Confirm enrollment fails with DIVISION_NOT_ASSIGNED when division is missing ──
  it("7. Confirm enrollment fails with DIVISION_NOT_ASSIGNED when division is missing", async () => {
    const { college, admin, deptA, courseA } = await setupEnvironment();

    await Timetable.create({
      college_id: college._id,
      department_id: deptA._id,
      course_id: courseA._id,
      semester: 1,
      academicYear: "2026-2027",
      division: "A",
      name: "BTCS Div A",
      status: "PUBLISHED",
      createdBy: admin._id,
    });

    const studentWithoutDiv = await createStudent({
      college_id: college._id,
      department_id: deptA._id,
      course_id: courseA._id,
      email: "nodiv@test.com",
      status: "APPROVED",
      category: "GEN",
      admissionYear: 2026,
      currentSemester: 1,
      currentAcademicYear: "2026-2027",
      division: null,
    });

    const adminAgent = request.agent(app);
    await adminAgent.post("/api/auth/login").send({ email: admin.email, password: "Test@123" }).expect(200);

    const res = await adminAgent
      .put(`/api/students/${studentWithoutDiv._id}/confirm-enrollment`)
      .expect(400);

    expect(res.body.error.code).toBe("DIVISION_NOT_ASSIGNED");
    expect(res.body.error.message).toMatch(/Student must have a division assigned before enrollment/);
  });

  // ── 8. Confirm enrollment succeeds when division is assigned ──
  it("8. Confirm enrollment succeeds when division is assigned", async () => {
    const { college, admin, deptA, courseA } = await setupEnvironment();

    const studentWithDiv = await createStudent({
      college_id: college._id,
      department_id: deptA._id,
      course_id: courseA._id,
      email: "withdiv@test.com",
      status: "APPROVED",
      category: "GEN",
      admissionYear: 2026,
      currentSemester: 1,
      currentAcademicYear: "2026-2027",
      division: "A",
    });

    const adminAgent = request.agent(app);
    await adminAgent.post("/api/auth/login").send({ email: admin.email, password: "Test@123" }).expect(200);

    const res = await adminAgent
      .put(`/api/students/${studentWithDiv._id}/confirm-enrollment`)
      .send({ confirmWithoutTimetable: true })
      .expect(200);

    expect(res.body.student.status).toBe("ENROLLED");

    const enrolled = await Student.findById(studentWithDiv._id);
    expect(enrolled.status).toBe("ENROLLED");
    expect(enrolled.division).toBe("A");
  });
});
