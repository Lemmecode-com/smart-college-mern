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
const app = require("../../app");
const Timetable = require("../../src/models/timetable.model");
const Student = require("../../src/models/student.model");

describe("Divisionless & Timetable-Aware Student Enrollment Workflow", () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  const setupBase = async (suffix = "1") => {
    const college = await createCollege({
      code: `ND${suffix}${Date.now()}`,
      email: `nodiv.${suffix}.${Date.now()}@test.com`,
    });
    const admin = await createUser({
      email: `admin.nd.${suffix}.${Date.now()}@test.com`,
      password: "Test@123",
      role: "COLLEGE_ADMIN",
      college_id: college._id,
      isActive: true,
    });
    const department = await createDepartment({
      college_id: college._id,
      name: "Postgraduate Studies",
      code: `PG${suffix}`,
      programsOffered: ["UG", "PG"],
      createdBy: admin._id,
    });

    const agent = request.agent(app);
    await agent
      .post("/api/auth/login")
      .send({ email: admin.email, password: "Test@123" })
      .expect(200);

    return { college, admin, department, agent };
  };

  it("allows single confirm-enrollment without division or confirmation when active common timetable (division: null) exists", async () => {
    const { college, admin, department, agent } = await setupBase("1");

    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      name: "M.Tech AI",
      code: "MTAI",
      programLevel: "PG",
      durationSemesters: 4,
      createdBy: admin._id,
    });

    await Timetable.create({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      semester: 1,
      academicYear: "2026-2027",
      division: null,
      name: "M.Tech AI Sem 1 Common",
      status: "PUBLISHED",
      createdBy: admin._id,
    });

    const student = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      fullName: "Common Batch Student",
      email: `cb.${Date.now()}@test.com`,
      status: "APPROVED",
      currentSemester: 1,
      currentAcademicYear: "2026-2027",
      division: null,
      enrollmentNumber: "MTAI-2026-001",
    });

    const validRes = await agent
      .get(`/api/students/${student._id}/valid-divisions`)
      .expect(200);
    expect(validRes.body.data.divisions).toEqual([]);
    expect(validRes.body.data.divisionRequired).toBe(false);
    expect(validRes.body.data.hasCommonTimetable).toBe(true);
    expect(validRes.body.data.hasActiveTimetable).toBe(true);

    const listRes = await agent
      .get("/api/students/approved-students?limit=20&divisionFilter=WITHOUT_DIVISION")
      .expect(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].divisionRequired).toBe(false);
    expect(listRes.body.data[0].hasActiveTimetable).toBe(true);

    const enrollRes = await agent
      .put(`/api/students/${student._id}/confirm-enrollment`)
      .expect(200);
    expect(enrollRes.body.student.status).toBe("ENROLLED");
    const saved = await Student.findById(student._id);
    expect(saved.status).toBe("ENROLLED");
    expect(saved.division).toBeNull();
  });

  it("requires confirmWithoutTimetable: true when no active timetable exists even if student.division is already filled", async () => {
    const { college, admin, department, agent } = await setupBase("2");

    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      name: "Diploma CS",
      code: "DIPCS",
      programLevel: "UG",
      durationSemesters: 6,
      createdBy: admin._id,
    });

    const stuNoDiv = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      fullName: "No Timetable No Div",
      email: `nt1.${Date.now()}@test.com`,
      status: "APPROVED",
      currentSemester: 1,
      currentAcademicYear: "2026-2027",
      division: null,
      enrollmentNumber: "DIPCS-2026-001",
    });

    const stuWithDiv = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      fullName: "No Timetable Prefilled Div",
      email: `nt2.${Date.now()}@test.com`,
      status: "APPROVED",
      currentSemester: 1,
      currentAcademicYear: "2026-2027",
      division: "A",
      enrollmentNumber: "DIPCS-2026-002",
    });

    // Without confirmation, both fail with TIMETABLE_CONFIRMATION_REQUIRED
    const fail1 = await agent
      .put(`/api/students/${stuNoDiv._id}/confirm-enrollment`)
      .expect(400);
    expect(fail1.body.error.code).toBe("TIMETABLE_CONFIRMATION_REQUIRED");

    const fail2 = await agent
      .put(`/api/students/${stuWithDiv._id}/confirm-enrollment`)
      .expect(400);
    expect(fail2.body.error.code).toBe("TIMETABLE_CONFIRMATION_REQUIRED");

    // With explicit confirmation, both succeed
    const ok1 = await agent
      .put(`/api/students/${stuNoDiv._id}/confirm-enrollment`)
      .send({ confirmWithoutTimetable: true })
      .expect(200);
    expect(ok1.body.student.status).toBe("ENROLLED");

    const ok2 = await agent
      .put(`/api/students/${stuWithDiv._id}/confirm-enrollment`)
      .send({ confirmWithoutTimetable: true })
      .expect(200);
    expect(ok2.body.student.status).toBe("ENROLLED");
  });

  it("bulk enrollment confirmation applies only to no-timetable students and never bypasses division checks", async () => {
    const { college, admin, department, agent } = await setupBase("3");

    const noTimetableCourse = await createCourse({
      college_id: college._id,
      department_id: department._id,
      name: "No Timetable Course",
      code: "NTC",
      programLevel: "UG",
      durationSemesters: 6,
      createdBy: admin._id,
    });

    const commonCourse = await createCourse({
      college_id: college._id,
      department_id: department._id,
      name: "M.Tech Data",
      code: "MTDT",
      programLevel: "PG",
      durationSemesters: 4,
      createdBy: admin._id,
    });

    const divCourse = await createCourse({
      college_id: college._id,
      department_id: department._id,
      name: "B.Tech CS",
      code: "BTCS",
      programLevel: "UG",
      durationSemesters: 8,
      createdBy: admin._id,
    });

    await Timetable.create({
      college_id: college._id,
      department_id: department._id,
      course_id: commonCourse._id,
      semester: 1,
      academicYear: "2026-2027",
      division: null,
      name: "PG Common",
      status: "PUBLISHED",
      createdBy: admin._id,
    });

    await Timetable.create({
      college_id: college._id,
      department_id: department._id,
      course_id: divCourse._id,
      semester: 1,
      academicYear: "2026-2027",
      division: "A",
      name: "UG Div A",
      status: "PUBLISHED",
      createdBy: admin._id,
    });

    const noTtStu = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: noTimetableCourse._id,
      fullName: "No TT Student",
      email: `ntt.${Date.now()}@test.com`,
      status: "APPROVED",
      currentSemester: 1,
      currentAcademicYear: "2026-2027",
      division: null,
      enrollmentNumber: "NTC-2026-001",
    });

    const commonStu = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: commonCourse._id,
      fullName: "Common TT Student",
      email: `ctt.${Date.now()}@test.com`,
      status: "APPROVED",
      currentSemester: 1,
      currentAcademicYear: "2026-2027",
      division: null,
      enrollmentNumber: "PG-2026-001",
    });

    const missingDivStu = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: divCourse._id,
      fullName: "Div Missing Student",
      email: `md.${Date.now()}@test.com`,
      status: "APPROVED",
      currentSemester: 1,
      currentAcademicYear: "2026-2027",
      division: null,
      enrollmentNumber: "UG-2026-001",
    });

    const unlistedDivStu = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: divCourse._id,
      fullName: "Unlisted Div Student",
      email: `ud.${Date.now()}@test.com`,
      status: "APPROVED",
      currentSemester: 1,
      currentAcademicYear: "2026-2027",
      division: "Z",
      enrollmentNumber: "UG-2026-002",
    });

    // Without confirmWithoutTimetable: commonStu enrolls, noTtStu & divCourse students fail
    const resWithout = await agent
      .post("/api/students/bulk-confirm-enrollment")
      .send({ studentIds: [noTtStu._id] })
      .expect(200);
    expect(resWithout.body.enrolled).toHaveLength(0);
    expect(resWithout.body.failed).toHaveLength(1);
    expect(resWithout.body.failed[0].reason).toMatch(/No active timetable/i);

    // With confirmWithoutTimetable: true, noTtStu & commonStu enroll; missingDivStu & unlistedDivStu stay rejected
    const bulkRes = await agent
      .post("/api/students/bulk-confirm-enrollment")
      .send({
        studentIds: [
          noTtStu._id,
          commonStu._id,
          missingDivStu._id,
          unlistedDivStu._id,
        ],
        confirmWithoutTimetable: true,
      })
      .expect(200);

    expect(bulkRes.body.enrolled).toHaveLength(2);
    expect(bulkRes.body.failed).toHaveLength(2);
    const failedIds = bulkRes.body.failed.map((f) => String(f.studentId));
    expect(failedIds).toContain(String(missingDivStu._id));
    expect(failedIds).toContain(String(unlistedDivStu._id));
  });

  it("rejects unlisted divisions at enrollment and blocks clearing division across APPROVED, OFFER_MADE, SEAT_CONFIRMED, and ENROLLED while allowing switching listed divisions", async () => {
    const { college, admin, department, agent } = await setupBase("4");

    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      name: "B.Tech Mech",
      code: "BTME",
      programLevel: "UG",
      durationSemesters: 8,
      createdBy: admin._id,
    });

    await Timetable.create({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      semester: 1,
      academicYear: "2026-2027",
      division: "A",
      name: "ME Div A",
      status: "PUBLISHED",
      createdBy: admin._id,
    });

    await Timetable.create({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      semester: 1,
      academicYear: "2026-2027",
      division: "B",
      name: "ME Div B",
      status: "PUBLISHED",
      createdBy: admin._id,
    });

    // Unlisted division rejected at enrollment
    const unlistedStu = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      fullName: "Unlisted Stu",
      email: `unl.${Date.now()}@test.com`,
      status: "APPROVED",
      currentSemester: 1,
      currentAcademicYear: "2026-2027",
      division: "Z",
      enrollmentNumber: "ME-2026-001",
    });

    const unlistedErr = await agent
      .put(`/api/students/${unlistedStu._id}/confirm-enrollment`)
      .expect(400);
    expect(unlistedErr.body.error.code).toBe("INVALID_DIVISION");

    // Block clearing division for all 4 assignable statuses when named divisions exist, while allowing change A -> B
    for (const st of ["APPROVED", "OFFER_MADE", "SEAT_CONFIRMED", "ENROLLED"]) {
      const stu = await createStudent({
        college_id: college._id,
        department_id: department._id,
        course_id: course._id,
        fullName: `Clear Block ${st}`,
        email: `clr.${st}.${Date.now()}@test.com`,
        status: st,
        currentSemester: 1,
        currentAcademicYear: "2026-2027",
        division: "A",
        enrollmentNumber: `ME-${st}-001`,
      });

      const clearErr = await agent
        .put(`/api/students/${stu._id}`)
        .send({ division: null })
        .expect(400);
      expect(clearErr.body.code).toBe("DIVISION_CLEAR_NOT_ALLOWED");

      const switchRes = await agent
        .put(`/api/students/${stu._id}`)
        .send({ division: "B" })
        .expect(200);
      expect(switchRes.body.data.student.division).toBe("B");
    }
  });

  it("supports post-enrollment division assignment once timetables are created later", async () => {
    const { college, admin, department, agent } = await setupBase("5");

    const course = await createCourse({
      college_id: college._id,
      department_id: department._id,
      name: "Evolving Batch Course",
      code: "EVBC",
      programLevel: "UG",
      durationSemesters: 6,
      createdBy: admin._id,
    });

    const student = await createStudent({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      fullName: "Post Enroll Student",
      email: `pe.${Date.now()}@test.com`,
      status: "APPROVED",
      currentSemester: 1,
      currentAcademicYear: "2026-2027",
      division: null,
      enrollmentNumber: "EVBC-2026-001",
    });

    // Requires confirmWithoutTimetable when no timetable exists
    await agent
      .put(`/api/students/${student._id}/confirm-enrollment`)
      .send({ confirmWithoutTimetable: true })
      .expect(200);

    // Filter returns ENROLLED student without division
    const noDivList = await agent
      .get("/api/students/approved-students?limit=20&divisionFilter=WITHOUT_DIVISION")
      .expect(200);
    expect(noDivList.body.data.map((s) => String(s._id))).toContain(String(student._id));

    // Later HOD creates divisioned timetable "A"
    await Timetable.create({
      college_id: college._id,
      department_id: department._id,
      course_id: course._id,
      semester: 1,
      academicYear: "2026-2027",
      division: "A",
      name: "EVBC Div A",
      status: "PUBLISHED",
      createdBy: admin._id,
    });

    const assignRes = await agent
      .post("/api/students/bulk-assign-division")
      .send({ studentIds: [student._id], division: "A" })
      .expect(200);
    expect(assignRes.body.data.updatedCount).toBe(1);

    const noDivAfter = await agent
      .get("/api/students/approved-students?limit=20&divisionFilter=WITHOUT_DIVISION")
      .expect(200);
    expect(noDivAfter.body.data).toHaveLength(0);
  });
});
