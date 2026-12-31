const request = require("supertest");
const { connectTestDb, clearTestDb, closeTestDb } = require("../setup/testDb");
const {
  createCollege,
  createUser,
  createDepartment,
  createCourse,
  createStudent,
} = require("../helpers/factories");
const app = require("../../app");

const PW = "Test@123";
const getErrorCode = (res) => res.body.code || res.body.error?.code;
const getErrorMessage = (res) => res.body.message || res.body.error?.message;

describe("Department Intake Sync & Capacity Quota Enforcement (#595)", () => {
  let college;
  let admin;
  let agent;

  beforeAll(async () => {
    await connectTestDb();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();

    college = await createCollege({
      code: "INTK01",
      name: "Intake Verification College",
      email: "intake@college.test",
    });

    admin = await createUser({
      email: "admin.intake@test.com",
      password: PW,
      role: "COLLEGE_ADMIN",
      college_id: college._id,
      isActive: true,
    });

    agent = request.agent(app);
    await agent
      .post("/api/auth/login")
      .send({ email: admin.email, password: PW })
      .expect(200);
  });

  describe("GET /api/departments & GET /api/departments/:id dynamic aggregation", () => {
    it("computes allocatedCourseCapacity (active courses only), enrolledStudentsCount, remainingIntake, and isOverAllocated", async () => {
      const deptCSE = await createDepartment({
        college_id: college._id,
        name: "Computer Science",
        code: "CSE",
        sanctionedStudentIntake: 120,
        createdBy: admin._id,
      });

      const deptMECH = await createDepartment({
        college_id: college._id,
        name: "Mechanical",
        code: "MECH",
        sanctionedStudentIntake: 60,
        createdBy: admin._id,
      });

      // CSE: two active courses (60 + 40 = 100) + one inactive course (50, must be excluded)
      const cseUG = await createCourse({
        college_id: college._id,
        department_id: deptCSE._id,
        name: "B.Tech CSE",
        code: "CSE-UG",
        maxStudents: 60,
        status: "ACTIVE",
        isActive: true,
        createdBy: admin._id,
      });
      await createCourse({
        college_id: college._id,
        department_id: deptCSE._id,
        name: "M.Tech CSE",
        code: "CSE-PG",
        maxStudents: 40,
        status: "ACTIVE",
        isActive: true,
        createdBy: admin._id,
      });
      await createCourse({
        college_id: college._id,
        department_id: deptCSE._id,
        name: "Diploma CSE",
        code: "CSE-DIP",
        maxStudents: 50,
        status: "INACTIVE",
        isActive: false,
        createdBy: admin._id,
      });

      // Legacy over-allocated department (90 > 60)
      await createCourse({
        college_id: college._id,
        department_id: deptMECH._id,
        name: "B.Tech MECH",
        code: "MECH-UG",
        maxStudents: 90,
        status: "ACTIVE",
        isActive: true,
        createdBy: admin._id,
      });

      // Students in CSE: 1 ENROLLED => enrolledStudentsCount = 1;
      // 1 APPROVED + 1 OFFER_MADE + 1 SEAT_CONFIRMED + 1 ENROLLED => occupiedSeatsCount = 4 (3 pending enrollment)
      // Plus 1 PENDING, 1 REJECTED, 1 ALUMNI => excluded from both counts
      await Promise.all([
        createStudent({ college_id: college._id, department_id: deptCSE._id, course_id: cseUG._id, status: "APPROVED" }),
        createStudent({ college_id: college._id, department_id: deptCSE._id, course_id: cseUG._id, status: "ENROLLED" }),
        createStudent({ college_id: college._id, department_id: deptCSE._id, course_id: cseUG._id, status: "OFFER_MADE" }),
        createStudent({ college_id: college._id, department_id: deptCSE._id, course_id: cseUG._id, status: "SEAT_CONFIRMED" }),
        createStudent({ college_id: college._id, department_id: deptCSE._id, course_id: cseUG._id, status: "PENDING" }),
        createStudent({ college_id: college._id, department_id: deptCSE._id, course_id: cseUG._id, status: "REJECTED" }),
        createStudent({ college_id: college._id, department_id: deptCSE._id, course_id: cseUG._id, status: "ALUMNI" }),
      ]);

      const listRes = await agent.get("/api/departments").expect(200);
      const depts = listRes.body.data.departments;

      const cseDto = depts.find((d) => String(d._id) === String(deptCSE._id));
      expect(cseDto.sanctionedStudentIntake).toBe(120);
      expect(cseDto.allocatedCourseCapacity).toBe(100);
      expect(cseDto.activeCourseCount).toBe(2);
      expect(cseDto.enrolledStudentsCount).toBe(1);
      expect(cseDto.occupiedSeatsCount).toBe(4);
      expect(cseDto.pendingEnrollmentCount).toBe(3);
      expect(cseDto.remainingIntake).toBe(20);
      expect(cseDto.isOverAllocated).toBe(false);

      const mechDto = depts.find((d) => String(d._id) === String(deptMECH._id));
      expect(mechDto.sanctionedStudentIntake).toBe(60);
      expect(mechDto.allocatedCourseCapacity).toBe(90);
      expect(mechDto.remainingIntake).toBe(0);
      expect(mechDto.isOverAllocated).toBe(true);

      const detailRes = await agent.get(`/api/departments/${deptCSE._id}`).expect(200);
      const detail = detailRes.body.data.department;
      expect(detail.allocatedCourseCapacity).toBe(100);
      expect(detail.enrolledStudentsCount).toBe(1);
      expect(detail.occupiedSeatsCount).toBe(4);
      expect(detail.pendingEnrollmentCount).toBe(3);
      expect(detail.remainingIntake).toBe(20);
    });
  });

  describe("Course creation, update & reactivation quota guards", () => {
    it("allows active courses up to sanctionedStudentIntake and blocks exceeding quota on create", async () => {
      const dept = await createDepartment({
        college_id: college._id,
        name: "Computer Engineering",
        code: "COMP",
        sanctionedStudentIntake: 120,
        createdBy: admin._id,
      });

      // Course 1: 60 / 120
      await agent
        .post("/api/courses")
        .send({
          department_id: dept._id,
          name: "B.Tech Comp A",
          code: "COMP-A",
          type: "THEORY",
          programLevel: "UG",
          durationSemesters: 8,
          credits: 160,
          maxStudents: 60,
        })
        .expect(201);

      // Course 2: +60 => 120 / 120 (exact ceiling allowed)
      await agent
        .post("/api/courses")
        .send({
          department_id: dept._id,
          name: "B.Tech Comp B",
          code: "COMP-B",
          type: "THEORY",
          programLevel: "UG",
          durationSemesters: 8,
          credits: 160,
          maxStudents: 60,
        })
        .expect(201);

      // Course 3: +1 => 121 > 120 (blocked)
      const exceedRes = await agent
        .post("/api/courses")
        .send({
          department_id: dept._id,
          name: "M.Tech Comp",
          code: "COMP-PG",
          type: "THEORY",
          programLevel: "PG",
          durationSemesters: 4,
          credits: 80,
          maxStudents: 1,
        })
        .expect(400);

      expect(getErrorCode(exceedRes)).toBe("DEPARTMENT_INTAKE_EXCEEDED");
      expect(getErrorMessage(exceedRes)).toContain("Remaining available capacity: 0");
    });

    it("blocks increasing maxStudents or moving a course into a full department on updateCourse", async () => {
      const deptA = await createDepartment({
        college_id: college._id,
        name: "Dept A",
        code: "DEPTA",
        sanctionedStudentIntake: 100,
        createdBy: admin._id,
      });
      const deptB = await createDepartment({
        college_id: college._id,
        name: "Dept B",
        code: "DEPTB",
        sanctionedStudentIntake: 50,
        createdBy: admin._id,
      });

      const c1 = await createCourse({
        college_id: college._id,
        department_id: deptA._id,
        name: "Course 1",
        code: "C1",
        maxStudents: 60,
        createdBy: admin._id,
      });
      await createCourse({
        college_id: college._id,
        department_id: deptB._id,
        name: "Course B1",
        code: "CB1",
        maxStudents: 40,
        createdBy: admin._id,
      });

      // Increasing c1 from 60 -> 110 exceeds Dept A quota (100)
      const incRes = await agent
        .put(`/api/courses/${c1._id}`)
        .send({ maxStudents: 110 })
        .expect(400);
      expect(getErrorCode(incRes)).toBe("DEPARTMENT_INTAKE_EXCEEDED");

      // Moving c1 (60) to Dept B (already 40/50) exceeds Dept B quota
      const moveRes = await agent
        .put(`/api/courses/${c1._id}`)
        .send({ department_id: deptB._id })
        .expect(400);
      expect(getErrorCode(moveRes)).toBe("DEPARTMENT_INTAKE_EXCEEDED");

      // Updating c1 within Dept A quota (60 -> 90) succeeds
      const okRes = await agent
        .put(`/api/courses/${c1._id}`)
        .send({ maxStudents: 90 })
        .expect(200);
      expect(okRes.body.data.course.maxStudents).toBe(90);

      // getCourseById exposes departmentQuota for EditCourse UI
      const getRes = await agent.get(`/api/courses/${c1._id}`).expect(200);
      expect(getRes.body.data.departmentQuota).toMatchObject({
        sanctionedStudentIntake: 100,
        allocatedCourseCapacity: 90,
        remainingIntake: 10,
        maxAllowedForCourse: 100,
      });
    });

    it("blocks reducing course maxStudents below admitted/enrolled student count", async () => {
      const dept = await createDepartment({
        college_id: college._id,
        name: "IT",
        code: "IT",
        sanctionedStudentIntake: 100,
        createdBy: admin._id,
      });

      const course = await createCourse({
        college_id: college._id,
        department_id: dept._id,
        name: "B.Tech IT",
        code: "IT101",
        maxStudents: 50,
        createdBy: admin._id,
      });

      await Promise.all([
        createStudent({ college_id: college._id, department_id: dept._id, course_id: course._id, status: "ENROLLED" }),
        createStudent({ college_id: college._id, department_id: dept._id, course_id: course._id, status: "APPROVED" }),
        createStudent({ college_id: college._id, department_id: dept._id, course_id: course._id, status: "SEAT_CONFIRMED" }),
      ]);

      const res = await agent
        .put(`/api/courses/${course._id}`)
        .send({ maxStudents: 2 })
        .expect(400);
      expect(getErrorCode(res)).toBe("COURSE_CAPACITY_BELOW_ENROLLED");
    });

    it("allows reducing capacity on a legacy over-allocated department toward compliance", async () => {
      const legacyDept = await createDepartment({
        college_id: college._id,
        name: "Legacy Over Dept",
        code: "LEG",
        sanctionedStudentIntake: 120,
        createdBy: admin._id,
      });

      const c1 = await createCourse({
        college_id: college._id,
        department_id: legacyDept._id,
        name: "Legacy C1",
        code: "LC1",
        maxStudents: 120,
        createdBy: admin._id,
      });
      await createCourse({
        college_id: college._id,
        department_id: legacyDept._id,
        name: "Legacy C2",
        code: "LC2",
        maxStudents: 60,
        createdBy: admin._id,
      });

      // Total is 180 > 120; reducing c1 from 120 to 90 still leaves 150 > 120,
      // but moves toward quota and must be allowed
      const reduceRes = await agent
        .put(`/api/courses/${c1._id}`)
        .send({ maxStudents: 90 })
        .expect(200);
      expect(reduceRes.body.data.course.maxStudents).toBe(90);
    });

    it("blocks reactivating a deactivated course when active capacity leaves insufficient intake", async () => {
      const dept = await createDepartment({
        college_id: college._id,
        name: "Civil Engineering",
        code: "CIV",
        sanctionedStudentIntake: 100,
        createdBy: admin._id,
      });

      const inactiveCourse = await createCourse({
        college_id: college._id,
        department_id: dept._id,
        name: "Inactive Civil Course",
        code: "CIV-OLD",
        maxStudents: 60,
        status: "INACTIVE",
        isActive: false,
        createdBy: admin._id,
      });

      // Remaining active capacity is 100; create another active course for 60
      await createCourse({
        college_id: college._id,
        department_id: dept._id,
        name: "Active Civil Course",
        code: "CIV-NEW",
        maxStudents: 60,
        status: "ACTIVE",
        isActive: true,
        createdBy: admin._id,
      });

      // Reactivating 60 + existing 60 = 120 > 100 (blocked)
      const failReactivate = await agent
        .put(`/api/courses/${inactiveCourse._id}/reactivate`)
        .expect(400);
      expect(getErrorCode(failReactivate)).toBe("DEPARTMENT_INTAKE_EXCEEDED");
    });
  });

  describe("Department update intake guard", () => {
    it("blocks lowering sanctionedStudentIntake below active course allocations", async () => {
      const dept = await createDepartment({
        college_id: college._id,
        name: "Electrical",
        code: "ELEC",
        sanctionedStudentIntake: 120,
        createdBy: admin._id,
      });

      await createCourse({
        college_id: college._id,
        department_id: dept._id,
        name: "B.Tech Electrical",
        code: "EL101",
        maxStudents: 100,
        createdBy: admin._id,
      });

      const failRes = await agent
        .put(`/api/departments/${dept._id}`)
        .send({ sanctionedStudentIntake: 80 })
        .expect(400);
      expect(getErrorCode(failRes)).toBe("INTAKE_BELOW_ALLOCATED_CAPACITY");

      const okRes = await agent
        .put(`/api/departments/${dept._id}`)
        .send({ sanctionedStudentIntake: 100 })
        .expect(200);
      expect(okRes.body.data.department.sanctionedStudentIntake).toBe(100);
    });
  });
});
